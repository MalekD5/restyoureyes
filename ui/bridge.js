/** The pages' only link to the app itself. */
const { core, event } = window.__TAURI__;

window.restYourEyes = {
  /** Calls back with the current state now, and again whenever it changes. */
  onState(callback) {
    event.listen('state', ({ payload }) => callback(payload))
      .then(() => core.invoke('get_state'))
      .then(callback);
  },
  send: (name, value) => core.invoke('act', { action: { name, value } }),
  /** Tells the app that this page is working. */
  alive: () => core.invoke('alive'),
};

// The browser's own menu has nothing useful here, except in the text field.
addEventListener('contextmenu', (event) => {
  if (!event.target.matches('input[type="number"]')) event.preventDefault();
});
