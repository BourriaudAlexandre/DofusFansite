// Pont minimal entre les pages et l'appli : quelques commandes et événements, rien d'autre.
const { contextBridge, ipcRenderer } = require('electron');
const EVENTS = new Set(['hotkey', 'pos', 'ocr', 'clickthrough', 'config', 'ocr-debug']);
contextBridge.exposeInMainWorld('grimoire', {
  on: (ev, cb) => { if (EVENTS.has(ev)) ipcRenderer.on(ev, (_e, data) => cb(data)); },
  send: (cmd, arg) => ipcRenderer.send('cmd', cmd, arg),
  offline: (cmd) => ipcRenderer.send('offline', cmd),
});
