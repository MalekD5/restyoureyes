//! Shows the break box on every monitor, and follows monitors as they come and go.

use std::{collections::HashMap, sync::Mutex, time::Duration};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::{log_error, platform};

pub const LABEL_PREFIX: &str = "box-";

/// A page answers every tick, so this much silence means it has crashed.
const SILENCE_LIMIT: Duration = Duration::from_secs(4);
/// A new page gets longer, for slow computers.
const LOADING_LIMIT: Duration = Duration::from_secs(10);

#[derive(Clone, Copy, PartialEq)]
pub enum Stage {
    Closed,
    /// Loaded out of sight, so the box appears the moment a break starts.
    Ready,
    Open,
}

/// The place a monitor covers, in physical pixels.
#[derive(Clone, Copy, PartialEq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// When each box's page last answered.
#[derive(Default)]
pub struct Heartbeats(Mutex<HashMap<String, Duration>>);

impl Heartbeats {
    /// Returns whether this is the page's first answer.
    pub fn beat(&self, label: &str) -> bool {
        self.lock().insert(label.into(), platform::now()).is_none()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Duration>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

struct BreakBox {
    window: WebviewWindow,
    area: Area,
    created: Duration,
    visible: bool,
}

#[derive(Default)]
pub struct Overlay {
    boxes: Vec<BreakBox>,
    created: u32,
}

impl Overlay {
    /// Brings the boxes in line with the stage and the monitors connected now.
    /// Runs on every tick, so anything that goes wrong is put right by the next.
    pub fn update(&mut self, app: &AppHandle, stage: Stage) {
        if stage == Stage::Closed {
            self.boxes.drain(..).for_each(|b| close(app, &b));
            return;
        }

        let areas = monitor_areas(app);
        let now = platform::now();
        self.boxes.retain(|b| {
            let silent = match app.state::<Heartbeats>().lock().get(b.window.label()) {
                Some(last) => now.saturating_sub(*last) > SILENCE_LIMIT,
                None => now.saturating_sub(b.created) > LOADING_LIMIT,
            };
            let keep = areas.contains(&b.area) && !silent;
            if !keep {
                close(app, b);
            }
            keep
        });

        for area in areas {
            if !self.boxes.iter().any(|b| b.area == area) {
                self.created += 1;
                match create(app, area, self.created) {
                    Ok(window) => self.boxes.push(BreakBox { window, area, created: platform::now(), visible: false }),
                    Err(error) => log_error(format!("could not create a box: {error}")),
                }
            }
        }

        if stage == Stage::Open {
            for b in self.boxes.iter_mut().filter(|b| !b.visible) {
                // Never show a box before its page works. It would cover the
                // screen without showing anything.
                if app.state::<Heartbeats>().lock().contains_key(b.window.label()) {
                    match platform::show_on_top(&b.window, b.area) {
                        Ok(()) => b.visible = true,
                        Err(error) => log_error(format!("could not show a box: {error}")),
                    }
                }
            }
        }
    }
}

fn monitor_areas(app: &AppHandle) -> Vec<Area> {
    let mut areas = Vec::new();
    for monitor in app.available_monitors().unwrap_or_default() {
        let (position, size) = (monitor.position(), monitor.size());
        let area = Area { x: position.x, y: position.y, width: size.width, height: size.height };
        // Mirrored monitors share one area and need one box.
        if !areas.contains(&area) {
            areas.push(area);
        }
    }
    areas
}

fn create(app: &AppHandle, area: Area, number: u32) -> tauri::Result<WebviewWindow> {
    let scale = app
        .available_monitors()?
        .iter()
        .find(|m| (m.position().x, m.position().y) == (area.x, area.y))
        .map_or(1.0, |m| m.scale_factor());
    let builder = WebviewWindowBuilder::new(
        app,
        format!("{LABEL_PREFIX}{number}"),
        WebviewUrl::App("overlay.html".into()),
    )
    .title("Rest Your Eyes")
    .position(area.x as f64 / scale, area.y as f64 / scale)
    .inner_size(area.width as f64 / scale, area.height as f64 / scale)
    .visible(false)
    .focused(false)
    .decorations(false)
    .shadow(false)
    // GTK ignores size changes to a fixed-size window. The box has no edges to drag.
    .resizable(cfg!(target_os = "linux"))
    .skip_taskbar(true)
    .always_on_top(true)
    .accept_first_mouse(true)
    .transparent(true);
    builder.build()
}

fn close(app: &AppHandle, b: &BreakBox) {
    app.state::<Heartbeats>().lock().remove(b.window.label());
    if let Err(error) = b.window.destroy() {
        log_error(format!("could not close a box: {error}"));
    }
}
