const path = require('node:path');
const { BrowserWindow, screen } = require('electron');

const MAX_CRASHES = 5;

/** Shows the break box on every monitor, and follows monitors as they come and go. */
class Overlay {
  #windows = new Map(); // display id -> BrowserWindow
  #active = false;
  #visible = false;
  #crashes = 0;
  #onDismiss;

  constructor({ onDismiss }) {
    this.#onDismiss = onDismiss;
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
      screen.on(event, () => this.#active && this.#matchDisplays());
    }
  }

  /** Loads the windows out of sight, so the box appears the moment a break starts. */
  prepare() {
    if (this.#active) return;
    this.#active = true;
    this.#crashes = 0;
    this.#matchDisplays();
  }

  show() {
    if (this.#visible) return;
    this.prepare();
    this.#visible = true;
    for (const [id, window] of this.#windows) this.#reveal(id, window);
  }

  hide() {
    this.#active = false;
    this.#visible = false;
    for (const id of [...this.#windows.keys()]) this.#remove(id);
  }

  send(state) {
    for (const window of this.#windows.values()) {
      if (!window.isDestroyed()) window.webContents.send('state', state);
    }
  }

  #matchDisplays() {
    const displays = new Map(screen.getAllDisplays().map((display) => [display.id, display]));
    for (const id of [...this.#windows.keys()]) if (!displays.has(id)) this.#remove(id);
    for (const [id, display] of displays) {
      const window = this.#windows.get(id);
      if (window) window.setBounds(display.bounds);
      else this.#create(display);
    }
  }

  #create(display) {
    const window = new BrowserWindow({
      ...display.bounds,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      acceptFirstMouse: true,
      enableLargerThanScreen: true,
      title: 'Rest Your Eyes',
      // A panel can float above another app's full-screen space on macOS.
      ...(process.platform === 'darwin' && { type: 'panel' }),
      // Keeps Linux window managers from tiling the box or putting it behind.
      ...(process.platform === 'linux' && { focusable: false }),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        backgroundThrottling: false,
      },
    });
    this.#windows.set(display.id, window);
    window.setAlwaysOnTop(true, 'screen-saver');
    if (process.platform !== 'win32') {
      window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    }

    window.webContents.once('did-finish-load', () => {
      window.loaded = true;
      this.#reveal(display.id, window);
    });
    // Closing the box by any other route, such as Alt+F4, counts as skipping.
    window.on('close', () => {
      if (this.#windows.get(display.id) === window) this.#onDismiss();
    });
    window.webContents.on('render-process-gone', () => {
      if (this.#windows.get(display.id) !== window) return;
      this.#remove(display.id);
      if (++this.#crashes <= MAX_CRASHES) this.#matchDisplays();
    });
    window.loadFile(path.join(__dirname, 'ui', 'overlay.html')).catch(() => {});
  }

  #reveal(id, window) {
    if (!this.#visible || !window.loaded || window.isDestroyed()) return;
    const display = screen.getAllDisplays().find((d) => d.id === id);
    // Shown without taking focus, so typing is not interrupted or sent to the box.
    window.showInactive();
    // Windows can size a new window using the wrong monitor's scaling. Setting
    // the bounds again once it is on the right monitor corrects that.
    if (display) window.setBounds(display.bounds);
    window.moveTop();
  }

  #remove(id) {
    const window = this.#windows.get(id);
    this.#windows.delete(id);
    if (window && !window.isDestroyed()) window.destroy();
  }
}

module.exports = { Overlay };
