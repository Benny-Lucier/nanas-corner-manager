'use strict';
// Gives the dashboard page just enough to show the version and ask for an update check.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ncmApp', {
  info: () => ipcRenderer.invoke('ncm-app-info'),
  updateStatus: () => ipcRenderer.invoke('ncm-update-status'),
  checkForUpdates: () => ipcRenderer.invoke('ncm-check-updates'),
  onUpdateStatus: (fn) => {
    ipcRenderer.on('ncm-update-status', (_e, status) => fn(status));
  },
});
