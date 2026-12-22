<p align="center"><img src="ui/assets/logo.svg" width="128" alt="Rest Your Eyes logo"></p>

# Rest Your Eyes

A small tray app for the 20-20-20 rule: every 20 minutes, look at something 20 feet away for 20 seconds. It runs on Windows, macOS and Linux.

When a break is due, a large box with a 20-second countdown appears in the middle of every monitor. It closes by itself.

## Using it

- **Skip:** press "Skip this break" on the box. The next interval starts straight away.
- **Pause and resume:** use the app window or the tray icon. The time left is kept.
- **Change the 20 minutes:** set any value from 1 to 240 in the app window. The countdown restarts.
- **Start automatically:** turn on "Start when I log in" in the app window. It then starts quietly in the tray.
- **Open the window again:** click the tray icon, or start the app a second time.

If the computer sleeps or is locked for 20 seconds or more, that counts as rest, and a full interval starts when you return.

## Installing

`npm run dist` creates installers in `src-tauri/target/release/bundle/`. Each system builds its own, and the GitHub workflow in `.github/workflows/build.yml` builds all three.

The app uses the web view that comes with the system, which keeps it small. On Windows 10 and 11 that is WebView2; the installer downloads it if it is missing. On Linux the `.deb` installs what it needs. The AppImage carries its own copy, so it is much larger.

**Upgrading from 1.0:** uninstall version 1.0 first. This version installs separately, so with both installed you would get two boxes. Set your interval and "Start when I log in" again afterwards.

The installers are not signed with a paid certificate, so the first launch shows a warning:

- **Windows:** choose "More info", then "Run anyway".
- **macOS:** open System Settings > Privacy & Security, then choose "Open Anyway".
- **Linux:** on Ubuntu 24.04 and later use the `.deb`, because the system restricts AppImages. GNOME hides tray icons unless the AppIndicator extension is installed. Without it, start the app again to open its window.

A game in exclusive full-screen mode can cover the box. Borderless full screen works.

## Development

The app is built with [Tauri](https://tauri.app). You need Node.js, Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```
npm install
npm start          # run from source
npm test           # timer and settings tests
npm run dist       # build the app and an installer for this system
npm run smoke      # Windows: run the built app and check the box on every monitor
npm run icons      # redraw every icon from scripts/make-icons.js
```

| File | Purpose |
| --- | --- |
| `src-tauri/src/timer.rs` | Decides when breaks start and end |
| `src-tauri/src/overlay.rs` | Shows the box on every monitor |
| `src-tauri/src/main.rs` | Connects the timer, windows, tray and settings |
| `src-tauri/src/platform.rs` | What differs per system: clock, screen lock, staying on top |
| `ui/` | The window and the break box |

The typeface is Atkinson Hyperlegible Next, by the Braille Institute, under the SIL Open Font License.
