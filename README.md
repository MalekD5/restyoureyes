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

### Windows

**With the installer:**

1. Download the file ending in `_x64-setup.exe` from the [latest release](https://github.com/MalekD5/restyoureyes/releases/latest).
2. Open it. If Windows shows a blue warning, choose "More info", then "Run anyway".
3. Follow the installer, then start "Rest Your Eyes" from the Start menu.

**With [Scoop](https://scoop.sh)**, which needs Git to add the bucket:

```
scoop bucket add restyoureyes https://github.com/MalekD5/restyoureyes
scoop install restyoureyes/restyoureyes
```

To update, quit the app first, then run `scoop update` and `scoop update restyoureyes`.

**With winget**, once Microsoft has accepted the first version there:

```
winget install MalekD5.RestYourEyes
```

To update, run `winget upgrade MalekD5.RestYourEyes`. It closes the app, so open it again afterwards.

### macOS

One download works on both Apple silicon and Intel Macs.

1. Download the file ending in `_universal.dmg` from the [latest release](https://github.com/MalekD5/restyoureyes/releases/latest).
2. Open it and drag "Rest Your Eyes" to the Applications folder.
3. Open the app. macOS blocks it the first time.
4. Open System Settings > Privacy & Security, then choose "Open Anyway".

### Linux

**Debian and Ubuntu:** download the file ending in `_amd64.deb` from the [latest release](https://github.com/MalekD5/restyoureyes/releases/latest), then run this in the download folder:

```
sudo apt install ./RestYourEyes_*_amd64.deb
```

**Other distributions:** download the file ending in `_amd64.AppImage` instead, then run:

```
chmod +x RestYourEyes_*_amd64.AppImage
./RestYourEyes_*_amd64.AppImage
```

On Ubuntu 24.04 and later use the `.deb`, because the system restricts AppImages.

GNOME hides tray icons unless the AppIndicator extension is installed. Without it, start the app again to open its window.

### Good to know

- **Security warnings:** Windows and macOS show them because the installers are not signed with a paid certificate.
- **Upgrading from 1.0:** uninstall version 1.0 first. Later versions install separately, so with both installed you would get two boxes. Set your interval and "Start when I log in" again afterwards.
- **Web view:** the app uses the one that comes with the system, which keeps it small. On Windows that is WebView2, and the installer downloads it if it is missing. With Scoop, run `scoop bucket add extras` and `scoop install extras/webview2` if you do not have it. On Linux the `.deb` installs what it needs. The AppImage carries its own copy, so it is much larger.
- **Games:** one in exclusive full-screen mode can cover the box. Borderless full screen works.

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

`npm run dist` creates installers in `src-tauri/target/release/bundle/`. Each system builds its own, and the GitHub workflow in `.github/workflows/build.yml` builds all three.

| File | Purpose |
| --- | --- |
| `src-tauri/src/timer.rs` | Decides when breaks start and end |
| `src-tauri/src/overlay.rs` | Shows the box on every monitor |
| `src-tauri/src/main.rs` | Connects the timer, windows, tray and settings |
| `src-tauri/src/platform.rs` | What differs per system: clock, screen lock, staying on top |
| `ui/` | The window and the break box |

### Releasing

```
npm version minor                 # or patch: sets the version, commits and tags it
git push --follow-tags
```

The tag makes `.github/workflows/build.yml` build every installer, publish them as a GitHub release, and update the Scoop and winget files. Run `git pull` afterwards to get those.

Scoop users get the new version from this repository straight away. For winget, send the files to Microsoft, who check every version. This opens a pull request from your GitHub account:

```
winget install Microsoft.WingetCreate   # only once
wingetcreate submit winget
```

The typeface is Atkinson Hyperlegible Next, by the Braille Institute, under the SIL Open Font License.

## Licence

[GPL-3.0-only](LICENSE)
