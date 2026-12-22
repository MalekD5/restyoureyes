#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod overlay;
mod platform;
mod settings;
mod timer;
mod tray;

use std::{
    fs,
    io::Write,
    panic::{catch_unwind, AssertUnwindSafe},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, Receiver, RecvTimeoutError, Sender},
        Mutex, OnceLock,
    },
    thread,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{window::Color, AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

use overlay::{Heartbeats, Overlay, Stage};
use settings::{clean_minutes, Settings, MAX_MINUTES, MIN_MINUTES};
use timer::{BreakTimer, Phase};
use tray::Tray;

const MINUTE: Duration = Duration::from_secs(60);
const BREAK: Duration = Duration::from_secs(20);
/// How long before a break its boxes are loaded.
const HEAD_START: Duration = Duration::from_secs(5);
const HIDDEN_FLAG: &str = "--hidden";
const MAX_LOG_BYTES: u64 = 512 * 1024;

/// Everything the windows and the tray can ask for.
#[derive(Clone, Copy, Deserialize)]
#[serde(tag = "name", content = "value", rename_all = "camelCase")]
enum Action {
    Pause,
    Resume,
    StartBreak,
    SkipBreak,
    /// In minutes. Nothing usable was typed if this is `None`.
    SetInterval(Option<f64>),
    SetAutostart(bool),
    Quit,
}

/// What the windows and the tray show.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    #[serde(rename = "state", serialize_with = "phase_name")]
    phase: Phase,
    remaining_ms: u64,
    break_ms: u64,
    interval_minutes: u32,
    min_minutes: u32,
    max_minutes: u32,
    autostart: bool,
    autostart_supported: bool,
}

fn phase_name<S: serde::Serializer>(phase: &Phase, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(match phase {
        Phase::Working => "working",
        Phase::Break => "break",
        Phase::Paused => "paused",
    })
}

/// Work for the thread that owns the windows and the tray.
enum Ui {
    Update,
    OpenMain,
}

/// Reachable from anywhere through the app handle.
struct Shared {
    actions: Sender<Action>,
    ui: Sender<Ui>,
    snapshot: Mutex<Snapshot>,
    /// Asking the system is slow, so not on every tick.
    autostart: AtomicBool,
}

impl Shared {
    fn snapshot(&self) -> Snapshot {
        let mut snapshot = self.snapshot.lock().unwrap_or_else(|p| p.into_inner()).clone();
        snapshot.autostart = self.autostart.load(Ordering::Relaxed);
        snapshot
    }
}

#[tauri::command]
fn get_state(app: AppHandle) -> Snapshot {
    app.state::<Shared>().snapshot()
}

#[tauri::command(rename = "act")]
fn act_command(app: AppHandle, action: Action) {
    act(&app, action);
}

/// Sent by a box's page every time it receives the state.
#[tauri::command]
fn alive(app: AppHandle, window: tauri::WebviewWindow) {
    if app.state::<Heartbeats>().beat(window.label()) {
        send_ui(&app, Ui::Update); // The page has just loaded, so it can be shown.
    }
}

fn act(app: &AppHandle, action: Action) {
    match action {
        Action::Quit => app.exit(0),
        Action::SetAutostart(enabled) => {
            let autostart = app.autolaunch();
            let result = if enabled { autostart.enable() } else { autostart.disable() };
            if let Err(error) = result {
                log_error(format!("could not change start at login: {error}"));
            }
            check_autostart(app); // Shows what the system really has, even if that failed.
            send_ui(app, Ui::Update);
        }
        _ => {
            let _ = app.state::<Shared>().actions.send(action);
        }
    }
}

fn send_ui(app: &AppHandle, message: Ui) {
    let _ = app.state::<Shared>().ui.send(message);
}

fn check_autostart(app: &AppHandle) {
    let enabled = autostart_supported() && app.autolaunch().is_enabled().unwrap_or(false);
    app.state::<Shared>().autostart.store(enabled, Ordering::Relaxed);
}

/// A development build should not register itself to start at login.
fn autostart_supported() -> bool {
    !cfg!(debug_assertions)
}

fn main() {
    platform::prepare();

    let app = tauri::Builder::default()
        // Must come first, so that a second copy stops before doing anything.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|arg| arg == HIDDEN_FLAG) && app.try_state::<Shared>().is_some() {
                send_ui(app, Ui::OpenMain);
            }
        }))
        .plugin(tauri_plugin_autostart::Builder::new().arg(HIDDEN_FLAG).build())
        .invoke_handler(tauri::generate_handler![get_state, act_command, alive])
        .on_window_event(|window, event| {
            // Closing a box by another route, such as Alt+F4, counts as skipping.
            if window.label().starts_with(overlay::LABEL_PREFIX) && matches!(event, WindowEvent::CloseRequested { .. }) {
                act(window.app_handle(), Action::SkipBreak);
            }
        })
        .setup(|app| {
            start(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not start Rest Your Eyes");

    app.run(|app, event| match event {
        // The last window closing is no reason to stop. Quit passes an exit code.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => send_ui(app, Ui::OpenMain),
        _ => {
            let _ = app;
        }
    });
}

fn start(app: &AppHandle) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory)?;

    let folder = app.path().app_config_dir()?;
    let _ = LOG_FILE.set(folder.join("error.log"));
    std::panic::set_hook(Box::new(|info| log_error(info)));

    let settings_file = folder.join("settings.json");
    let settings = Settings::load(&settings_file);
    let interval = MINUTE * settings.interval_minutes;
    let (actions, action_queue) = channel();
    let (ui, ui_queue) = channel();
    app.manage(Heartbeats::default());
    app.manage(Shared {
        actions,
        ui,
        autostart: AtomicBool::new(false),
        snapshot: Mutex::new(Snapshot {
            phase: Phase::Working,
            remaining_ms: interval.as_millis() as u64,
            break_ms: BREAK.as_millis() as u64,
            interval_minutes: settings.interval_minutes,
            min_minutes: MIN_MINUTES,
            max_minutes: MAX_MINUTES,
            autostart: false,
            autostart_supported: autostart_supported(),
        }),
    });

    // Some Linux desktops have no tray. The window does everything too.
    let tray = catch_unwind(AssertUnwindSafe(|| Tray::new(app)))
        .ok()
        .and_then(|tray| tray.map_err(|error| log_error(format!("no tray: {error}"))).ok());

    // The timer never waits for the screen: a slow window or an open menu can
    // only hold up the second thread.
    let handle = app.clone();
    thread::spawn(move || run_timer(&handle, &action_queue, settings, settings_file));
    let handle = app.clone();
    thread::spawn(move || run_ui(&handle, &ui_queue, tray));

    if !std::env::args().any(|arg| arg == HIDDEN_FLAG) {
        send_ui(app, Ui::OpenMain);
    }
    Ok(())
}

fn run_timer(app: &AppHandle, actions: &Receiver<Action>, mut settings: Settings, settings_file: PathBuf) {
    let mut timer = BreakTimer::new(MINUTE * settings.interval_minutes, BREAK, platform::now());
    loop {
        let action = match timer.next_tick(platform::now()) {
            Some(wait) => actions.recv_timeout(wait),
            None => actions.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match action {
            // The lock check asks the system, so do it before reading the clock.
            Err(RecvTimeoutError::Timeout) => {
                let locked = platform::is_locked();
                timer.tick(platform::now(), locked);
            }
            Err(RecvTimeoutError::Disconnected) => return,
            Ok(Action::Pause) => timer.pause(platform::now()),
            Ok(Action::Resume) => timer.resume(platform::now()),
            Ok(Action::StartBreak) => timer.start_break(platform::now()),
            Ok(Action::SkipBreak) => timer.skip_break(platform::now()),
            Ok(Action::SetInterval(Some(minutes))) => {
                settings.interval_minutes = clean_minutes(minutes);
                if let Err(error) = settings.save(&settings_file) {
                    log_error(format!("could not save the settings: {error}"));
                }
                timer.set_interval(MINUTE * settings.interval_minutes, platform::now());
            }
            Ok(Action::SetInterval(None) | Action::SetAutostart(_) | Action::Quit) => {}
        }

        let shared = app.state::<Shared>();
        {
            let mut snapshot = shared.snapshot.lock().unwrap_or_else(|p| p.into_inner());
            snapshot.phase = timer.phase();
            snapshot.remaining_ms = timer.remaining(platform::now()).as_millis() as u64;
            snapshot.interval_minutes = settings.interval_minutes;
        }
        let _ = shared.ui.send(Ui::Update);
    }
}

fn run_ui(app: &AppHandle, queue: &Receiver<Ui>, mut tray: Option<Tray>) {
    let mut overlay = Overlay::default();
    while let Ok(first) = queue.recv() {
        // After a hold-up, catch up in one go. Only the newest state matters.
        let open = std::iter::once(first)
            .chain(queue.try_iter())
            .fold(false, |open, message| open | matches!(message, Ui::OpenMain));
        let result = catch_unwind(AssertUnwindSafe(|| {
            if open {
                check_autostart(app);
                if let Err(error) = open_main_window(app) {
                    log_error(format!("could not open the window: {error}"));
                }
            }
            let snapshot = app.state::<Shared>().snapshot();
            overlay.update(app, match snapshot.phase {
                Phase::Break => Stage::Open,
                Phase::Working if snapshot.remaining_ms <= HEAD_START.as_millis() as u64 => Stage::Ready,
                _ => Stage::Closed,
            });
            if let Err(error) = app.emit("state", &snapshot) {
                log_error(format!("could not update the windows: {error}"));
            }
            if let Some(Err(error)) = tray.as_mut().map(|tray| tray.update(app, &snapshot)) {
                log_error(format!("could not update the tray: {error}"));
            }
        }));
        drop(result); // A panic has been written down by the hook. Carry on.
    }
}

fn open_main_window(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("main.html".into()))
        .title("Rest Your Eyes")
        .inner_size(420.0, 590.0)
        .resizable(false)
        .maximizable(false)
        .background_color(Color(11, 74, 67, 255))
        .center()
        .build()?;
    window.set_focus()
}

static LOG_FILE: OnceLock<PathBuf> = OnceLock::new();

/// Problems are written down, and the app carries on.
fn log_error(message: impl std::fmt::Display) {
    let Some(file) = LOG_FILE.get() else { return };
    if fs::metadata(file).is_ok_and(|info| info.len() > MAX_LOG_BYTES) {
        let _ = fs::remove_file(file);
    }
    let _ = file.parent().map(fs::create_dir_all);
    if let Ok(mut log) = fs::OpenOptions::new().create(true).append(true).open(file) {
        let time = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
        let _ = writeln!(log, "[{}] {message}", time.as_secs());
    }
}
