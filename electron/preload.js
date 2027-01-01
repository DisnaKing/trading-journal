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
  importBackup: (currentDb) => ipcRenderer.invoke('backup:import', currentDb),

  getExternal: () => ipcRenderer.invoke('external:get'),
  chooseExternal: () => ipcRenderer.invoke('external:choose'),
  clearExternal: () => ipcRenderer.invoke('external:clear'),
  copyExternalNow: () => ipcRenderer.invoke('external:copyNow'),
  onBackupStatus: (callback) => {
    const listener = (_e, status) => callback(status);
    ipcRenderer.on('backup:status', listener);
    return () => ipcRenderer.removeListener('backup:status', listener);
  },

  onBackupWarning: (callback) => {
    const listener = (_e, message) => callback(message);
    ipcRenderer.on('backup:warning', listener);
    return () => ipcRenderer.removeListener('backup:warning', listener);
  },

  // El aviso de recuperación cambia cuando se aparta un rescate al guardar.
  onNotice: (callback) => {
    const listener = (_e, notice) => callback(notice);
    ipcRenderer.on('notice:update', listener);
    return () => ipcRenderer.removeListener('notice:update', listener);
  },

  // Al cerrar, main pide vaciar el guardado pendiente y espera la respuesta.
  onFlushRequest: (handler) => {
    const listener = async (_e, id) => {
      let ok = false;
      try {
        ok = Boolean(await handler());
      } catch {}
      ipcRenderer.send('app:flush-done', id, ok);
    };
    ipcRenderer.on('app:flush-request', listener);
    return () => ipcRenderer.removeListener('app:flush-request', listener);
  },

  dismissNotice: () => ipcRenderer.invoke('notice:dismiss'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  confirm: (opts) => ipcRenderer.invoke('app:confirm', opts),

  getUpdateStatus: () => ipcRenderer.invoke('update:status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (callback) => {
    const listener = (_e, status) => callback(status);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  },
});
