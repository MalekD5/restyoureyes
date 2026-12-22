use tauri::{
    image::Image,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle,
};

use crate::{timer::Phase, Action, Snapshot, Ui};

pub struct Tray {
    icon: TrayIcon,
    phase: Option<Phase>,
    tooltip: String,
}

impl Tray {
    pub fn new(app: &AppHandle) -> tauri::Result<Self> {
        let icon = TrayIconBuilder::new()
            .icon_templated(image(false)?)
            .show_menu_on_left_click(cfg!(not(windows)))
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => crate::send_ui(app, Ui::OpenMain),
                "pause" => crate::act(app, Action::Pause),
                "resume" => crate::act(app, Action::Resume),
                "startBreak" => crate::act(app, Action::StartBreak),
                "skipBreak" => crate::act(app, Action::SkipBreak),
                "quit" => crate::act(app, Action::Quit),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                let clicked = matches!(
                    event,
                    TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }
                );
                if cfg!(windows) && clicked {
                    crate::send_ui(tray.app_handle(), Ui::OpenMain);
                }
            })
            .build(app)?;
        Ok(Self { icon, phase: None, tooltip: String::new() })
    }

    pub fn update(&mut self, app: &AppHandle, snapshot: &Snapshot) -> tauri::Result<()> {
        let tooltip = match snapshot.phase {
            Phase::Working => {
                format!("Rest Your Eyes: next break in {} min", snapshot.remaining_ms.div_ceil(60_000))
            }
            Phase::Break => "Rest Your Eyes: look 20 feet away".into(),
            Phase::Paused => "Rest Your Eyes: paused".into(),
        };
        if tooltip != self.tooltip {
            self.icon.set_tooltip(Some(&tooltip))?;
            self.tooltip = tooltip;
        }

        // Rebuilt only on a change of phase, so an open menu is not disturbed.
        if self.phase == Some(snapshot.phase) {
            return Ok(());
        }
        let item = |id: &str, text: &str| MenuItemBuilder::with_id(id, text).build(app);
        let menu = MenuBuilder::new(app)
            .item(&item("open", "Open Rest Your Eyes")?)
            .separator()
            .item(&match snapshot.phase {
                Phase::Paused => item("resume", "Resume")?,
                _ => item("pause", "Pause")?,
            })
            .item(&match snapshot.phase {
                Phase::Break => item("skipBreak", "Skip this break")?,
                _ => item("startBreak", "Take a break now")?,
            })
            .separator()
            .item(&item("quit", "Quit")?)
            .build()?;
        self.icon.set_menu(Some(menu))?;
        self.icon.set_icon_templated(Some(image(snapshot.phase == Phase::Paused)?))?;
        self.phase = Some(snapshot.phase);
        Ok(())
    }
}

fn image(paused: bool) -> tauri::Result<Image<'static>> {
    let png: &[u8] = match (cfg!(target_os = "macos"), paused) {
        (true, false) => include_bytes!("../icons/tray-mac.png"),
        (true, true) => include_bytes!("../icons/tray-mac-paused.png"),
        (false, false) => include_bytes!("../icons/tray.png"),
        (false, true) => include_bytes!("../icons/tray-paused.png"),
    };
    Image::from_bytes(png)
}
