const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('restYourEyes', {
  /** Calls back with the current state now, and again whenever it changes. */
  onState(callback) {
    ipcRenderer.on('state', (_event, state) => callback(state));
    ipcRenderer.invoke('get-state').then(callback);
  },
  send: (action, value) => ipcRenderer.send('action', action, value),
});
