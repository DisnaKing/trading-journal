const { contextBridge, ipcRenderer } = require('electron');

// Unico puente entre la interfaz (React) y el sistema de ficheros.
// El renderer no tiene acceso a Node: solo puede llamar a estas funciones.
contextBridge.exposeInMainWorld('api', {
  loadDb: () => ipcRenderer.invoke('db:load'),
  saveDb: (db) => ipcRenderer.invoke('db:save', db),

  saveMedia: (bytes, mime, name) => ipcRenderer.invoke('media:save', { bytes, mime, name }),
  pickImages: () => ipcRenderer.invoke('media:pick'),
  deleteMedia: (url) => ipcRenderer.invoke('media:delete', url),

  exportBackup: (db) => ipcRenderer.invoke('backup:export', db),
  importBackup: () => ipcRenderer.invoke('backup:import'),

  appInfo: () => ipcRenderer.invoke('app:info'),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  confirm: (opts) => ipcRenderer.invoke('app:confirm', opts),
});
