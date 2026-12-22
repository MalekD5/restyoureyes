//! The few things each system does in its own way.

use std::time::Duration;

/// Time since some fixed moment. It keeps counting while the computer sleeps
/// and takes no notice of changes to the date, time zone or daylight saving.
#[cfg(windows)]
pub fn now() -> Duration {
    use std::{sync::OnceLock, time::Instant};
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed()
}

#[cfg(unix)]
pub fn now() -> Duration {
    #[cfg(target_os = "macos")]
    const CLOCK: libc::clockid_t = libc::CLOCK_MONOTONIC_RAW;
    #[cfg(not(target_os = "macos"))]
    const CLOCK: libc::clockid_t = libc::CLOCK_BOOTTIME;
    let mut time = libc::timespec { tv_sec: 0, tv_nsec: 0 };
    // SAFETY: `time` is valid for writing, and both clocks always exist.
    unsafe { libc::clock_gettime(CLOCK, &mut time) };
    Duration::new(time.tv_sec as u64, time.tv_nsec as u32)
}

/// Runs before anything else in the app.
pub fn prepare() {
    #[cfg(target_os = "linux")]
    {
        use std::env::{set_var, var_os};
        // Wayland does not let an app place a window or keep it on top, and the
        // break box needs both. XWayland, which every major desktop includes, does.
        if var_os("DISPLAY").is_some() {
            set_var("GDK_BACKEND", "x11");
        }
        // WebKit's faster renderer shows blank windows with some NVIDIA drivers.
        if var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
}

/// Whether the screen is locked. If the system cannot say, it counts as unlocked.
#[cfg(windows)]
pub fn is_locked() -> bool {
    use windows_sys::Win32::System::RemoteDesktop::*;
    let mut info = std::ptr::null_mut();
    let mut size = 0;
    // SAFETY: on success Windows points `info` at a WTSINFOEXW, freed once read.
    unsafe {
        let found = WTSQuerySessionInformationW(
            WTS_CURRENT_SERVER_HANDLE,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut info,
            &mut size,
        );
        if found == 0 || info.is_null() {
            return false;
        }
        let session = &*info.cast::<WTSINFOEXW>();
        let locked = session.Level == 1
            && session.Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_LOCK as i32;
        WTSFreeMemory(info.cast());
        locked
    }
}

#[cfg(target_os = "macos")]
pub fn is_locked() -> bool {
    use objc2_core_foundation::{CFBoolean, CFString};
    let key = CFString::from_static_str("CGSSessionScreenIsLocked");
    objc2_core_graphics::CGSessionCopyCurrentDictionary().is_some_and(|session| {
        // SAFETY: the key is a CFString, and macOS stores a CFBoolean under it.
        let value = unsafe { session.value((&raw const *key).cast()) };
        !value.is_null() && unsafe { &*value.cast::<CFBoolean>() }.as_bool()
    })
}

#[cfg(target_os = "linux")]
pub fn is_locked() -> bool {
    use std::sync::OnceLock;
    use zbus::{blocking::{connection, proxy, Proxy}, proxy::CacheProperties};

    fn session() -> zbus::Result<Proxy<'static>> {
        // The limit keeps a stuck system service from holding up the timer.
        let bus = connection::Builder::system()?.method_timeout(Duration::from_secs(1)).build()?;
        proxy::Builder::new(&bus)
            .destination("org.freedesktop.login1")?
            .path("/org/freedesktop/login1/session/auto")?
            .interface("org.freedesktop.login1.Session")?
            .cache_properties(CacheProperties::No)
            .build()
    }

    static SESSION: OnceLock<Option<Proxy<'static>>> = OnceLock::new();
    SESSION
        .get_or_init(|| session().ok())
        .as_ref()
        .is_some_and(|session| session.get_property("LockedHint").unwrap_or(false))
}

/// Shows a window over exactly this area, above everything else, without
/// taking the keyboard away from whatever is being typed in.
#[cfg(windows)]
pub fn show_on_top(window: &tauri::WebviewWindow, area: crate::overlay::Area) -> tauri::Result<()> {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    let handle = window.hwnd()?.0;
    // Moving to a monitor with different scaling can resize the window on the
    // way. The second call corrects that.
    for _ in 0..2 {
        // SAFETY: a plain call on a window this app owns.
        unsafe {
            SetWindowPos(
                handle,
                HWND_TOPMOST,
                area.x,
                area.y,
                area.width as i32,
                area.height as i32,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )
        };
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn show_on_top(window: &tauri::WebviewWindow, _area: crate::overlay::Area) -> tauri::Result<()> {
    use objc2_app_kit::{NSScreenSaverWindowLevel, NSWindow, NSWindowCollectionBehavior};
    let window = window.clone();
    window.clone().run_on_main_thread(move || {
        let Ok(handle) = window.ns_window() else { return };
        // SAFETY: the pointer is this live window, used on the main thread.
        let window = unsafe { &*handle.cast::<NSWindow>() };
        window.setLevel(NSScreenSaverWindowLevel);
        // Also above other apps in full screen, and on every desktop space.
        window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::Stationary,
        );
        window.orderFrontRegardless();
    })
}

#[cfg(target_os = "linux")]
pub fn show_on_top(window: &tauri::WebviewWindow, area: crate::overlay::Area) -> tauri::Result<()> {
    use gtk::prelude::*;
    let window = window.clone();
    window.clone().run_on_main_thread(move || {
        let Ok(window) = window.gtk_window() else { return };
        window.realize();
        // Keeps window managers from tiling the box or putting it behind.
        if let Some(surface) = window.window() {
            surface.set_override_redirect(true);
        }
        let scale = window.scale_factor().max(1);
        window.move_(area.x / scale, area.y / scale);
        window.resize(area.width as i32 / scale, area.height as i32 / scale);
        window.show_all();
        if let Some(surface) = window.window() {
            surface.raise();
        }
    })
}
