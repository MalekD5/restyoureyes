const path = require('node:path');
const { Menu, Tray, nativeImage } = require('electron');

const asset = (name) => path.join(__dirname, 'assets', name);

function icon(paused) {
  if (process.platform === 'win32') return asset(paused ? 'tray-paused.ico' : 'tray.ico');
  if (process.platform === 'darwin') {
    const image = nativeImage.createFromPath(asset(paused ? 'trayPausedTemplate.png' : 'trayTemplate.png'));
    image.setTemplateImage(true);
    return image;
  }
  return asset(paused ? 'tray-paused.png' : 'tray.png');
}

class AppTray {
  #tray = new Tray(icon(false));
  #actions;
  #state = null;
  #tooltip = null;

  constructor(actions) {
    this.#actions = actions;
    // On macOS a click already opens the menu.
    if (process.platform !== 'darwin') this.#tray.on('click', actions.open);
  }

  update({ state, remainingMs }) {
    const minutes = Math.ceil(remainingMs / 60000);
    const tooltip = {
      working: `Rest Your Eyes: next break in ${minutes} min`,
      break: 'Rest Your Eyes: look 20 feet away',
      paused: 'Rest Your Eyes: paused',
    }[state];
    if (tooltip !== this.#tooltip) this.#tray.setToolTip((this.#tooltip = tooltip));

    // Rebuilt only on a change of state, so an open menu is not disturbed.
    if (state === this.#state) return;
    this.#state = state;
    const { open, pause, resume, startBreak, skipBreak, quit } = this.#actions;
    this.#tray.setImage(icon(state === 'paused'));
    this.#tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Rest Your Eyes', click: open },
      { type: 'separator' },
      state === 'paused' ? { label: 'Resume', click: resume } : { label: 'Pause', click: pause },
      state === 'break'
        ? { label: 'Skip this break', click: skipBreak }
        : { label: 'Take a break now', click: startBreak },
      { type: 'separator' },
      { label: 'Quit', click: quit },
    ]));
  }
}

module.exports = { AppTray };
