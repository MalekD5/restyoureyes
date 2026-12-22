const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { desktopEntry } = require('./desktop-entry');

const HIDDEN_FLAG = '--hidden';
// The Windows registry value. build/installer.nsh removes it on uninstall.
const LOGIN_ITEM = { name: 'RestYourEyes', args: [HIDDEN_FLAG] };

// Run from source, this would register the bare Electron program.
const supported = () => app.isPackaged;

function linuxFile() {
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(config, 'autostart', 'restyoureyes.desktop');
}

function isEnabled() {
  if (!supported()) return false;
  if (process.platform === 'linux') return fs.existsSync(linuxFile());
  const item = app.getLoginItemSettings({ args: LOGIN_ITEM.args });
  // On Windows, openAtLogin does not find entries with a custom name. The other
  // property does, and also notices an entry switched off in Task Manager.
  return process.platform === 'win32' ? item.executableWillLaunchAtLogin : item.openAtLogin;
}

function setEnabled(enabled) {
  if (!supported()) return;
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({ ...LOGIN_ITEM, openAtLogin: enabled });
  } else if (enabled) {
    fs.mkdirSync(path.dirname(linuxFile()), { recursive: true });
    // Inside an AppImage, execPath is a temporary mount. APPIMAGE is the real file.
    const program = process.env.APPIMAGE || process.execPath;
    // Some systems can only run the AppImage unsandboxed, so start it the same way again.
    const args = app.commandLine.hasSwitch('no-sandbox') ? [HIDDEN_FLAG, '--no-sandbox'] : [HIDDEN_FLAG];
    fs.writeFileSync(linuxFile(), desktopEntry(program, args));
  } else {
    fs.rmSync(linuxFile(), { force: true });
  }
}

/** An AppImage may have been moved or replaced since the entry was written. */
function refresh() {
  if (process.platform === 'linux' && isEnabled()) setEnabled(true);
}

function wasStartedAtLogin() {
  if (process.argv.includes(HIDDEN_FLAG)) return true;
  return process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin;
}

module.exports = { HIDDEN_FLAG, supported, isEnabled, setEnabled, refresh, wasStartedAtLogin };
