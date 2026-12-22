const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, ipcMain, powerMonitor } = require('electron');
const autostart = require('./autostart');
const { BreakTimer } = require('./break-timer');
const { Overlay } = require('./overlay');
const { AppTray } = require('./tray');
const { cleanMinutes, loadSettings, saveSettings, MIN_MINUTES, MAX_MINUTES } = require('./settings');

const MINUTE = 60 * 1000;
const BREAK_MS = 20 * 1000;
const PREPARE_MS = 5 * 1000;
const MAX_LOG_BYTES = 512 * 1024;

// An unexpected error is written down, and the timer keeps running.
process.on('uncaughtException', logError);
process.on('unhandledRejection', logError);

let settings;
let timer;
let overlay;
let tray;
let mainWindow = null;
let startsAtLogin = false; // Asking the system is slow, so not on every tick.

if (needsXWayland()) {
  app.relaunch({
    execPath: process.env.APPIMAGE || process.execPath,
    args: [...process.argv.slice(1), '--ozone-platform=x11'],
  });
  app.exit();
} else if (app.requestSingleInstanceLock()) {
  app.setAppUserModelId('com.malekd5.restyoureyes');
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes(autostart.HIDDEN_FLAG)) app.whenReady().then(openMainWindow);
  });
  app.on('activate', () => app.whenReady().then(openMainWindow));
  app.on('window-all-closed', () => {}); // Keep running in the tray.
  app.whenReady().then(start);
} else {
  app.quit();
}

/**
 * Wayland does not let an app place a window or keep it on top, and the break
 * box needs both. XWayland, which every major desktop includes, allows them.
 * It can only be chosen on the command line, so the app restarts itself once.
 */
function needsXWayland() {
  return process.platform === 'linux'
    && Boolean(process.env.WAYLAND_DISPLAY && process.env.DISPLAY)
    && !process.argv.some((arg) => arg.startsWith('--ozone-platform'));
}

function start() {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  settings = loadSettings(settingsFile());

  timer = new BreakTimer({
    intervalMs: settings.intervalMinutes * MINUTE,
    breakMs: BREAK_MS,
    canBreak: () => powerMonitor.getSystemIdleState(1) !== 'locked',
  });
  overlay = new Overlay({ onDismiss: () => timer.skipBreak() });

  const actions = {
    open: openMainWindow,
    pause: () => timer.pause(),
    resume: () => timer.resume(),
    startBreak: () => timer.startBreak(),
    skipBreak: () => timer.skipBreak(),
    quit: () => app.quit(),
    setInterval: changeInterval,
    setAutostart: changeAutostart,
  };
  ipcMain.handle('get-state', () => currentState());
  ipcMain.on('action', (_event, name, value) => {
    if (Object.hasOwn(actions, name)) actions[name](value);
  });

  try {
    tray = new AppTray(actions);
  } catch (error) {
    logError(error); // Some Linux desktops have no tray. The window does everything too.
  }

  timer.on('change', update);
  timer.on('tick', update);
  timer.resume();

  restartAfterAbsence('suspend', 'resume');
  restartAfterAbsence('lock-screen', 'unlock-screen');

  if (!autostart.wasStartedAtLogin()) openMainWindow();
  try {
    autostart.refresh();
  } catch (error) {
    logError(error);
  }
}

/** Brings everything on screen in line with the timer. */
function update() {
  const { state, remainingMs } = timer;
  if (state === 'break') overlay.show();
  else if (state === 'working' && remainingMs <= PREPARE_MS) overlay.prepare();
  else overlay.hide();

  const now = currentState();
  overlay.send(now);
  if (mainWindow) mainWindow.webContents.send('state', now);
  tray?.update(now);
}

function currentState() {
  return {
    state: timer.state,
    remainingMs: timer.remainingMs,
    breakMs: BREAK_MS,
    intervalMinutes: settings.intervalMinutes,
    minMinutes: MIN_MINUTES,
    maxMinutes: MAX_MINUTES,
    autostart: startsAtLogin,
    autostartSupported: autostart.supported(),
  };
}

function changeInterval(value) {
  settings.intervalMinutes = cleanMinutes(value, settings.intervalMinutes);
  try {
    saveSettings(settingsFile(), settings);
  } catch (error) {
    logError(error);
  }
  timer.setInterval(settings.intervalMinutes * MINUTE);
  update();
}

function changeAutostart(enabled) {
  try {
    autostart.setEnabled(Boolean(enabled));
  } catch (error) {
    logError(error);
  }
  startsAtLogin = autostart.isEnabled();
  update(); // Shows what the system really has, even if the change failed.
}

/** Time away from the screen is rest, so coming back starts a fresh interval. */
function restartAfterAbsence(leaveEvent, returnEvent) {
  let leftAt = null;
  powerMonitor.on(leaveEvent, () => { leftAt = Date.now(); });
  powerMonitor.on(returnEvent, () => {
    if (leftAt !== null && Date.now() - leftAt >= BREAK_MS) timer.restart();
    leftAt = null;
  });
}

function openMainWindow() {
  startsAtLogin = autostart.isEnabled();
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 420,
    height: 590,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: '#0b4a43',
    title: 'Rest Your Eyes',
    ...(process.platform === 'linux' && { icon: path.join(__dirname, 'assets', 'logo.png') }),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.on('render-process-gone', () => mainWindow?.destroy());
  mainWindow.loadFile(path.join(__dirname, 'ui', 'main.html')).catch(logError);
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function logError(error) {
  try {
    const file = path.join(app.getPath('userData'), 'error.log');
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) fs.rmSync(file);
    fs.appendFileSync(file, `${new Date().toISOString()} ${error?.stack ?? error}\n`);
  } catch {}
}
