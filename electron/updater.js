'use strict';
/* ------------------------------------------------------------------
   Actualizaciones automáticas con electron-updater.
   Lee las releases públicas de DisnaKing/trading-journal.
   No lleva ningún token: el repositorio de instaladores es público.
   La caché de descarga vive en %LOCALAPPDATA%, no en la carpeta de datos.
------------------------------------------------------------------- */

const { app, dialog } = require('electron');
const { createUpdateState } = require('./update-status');

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 2500;

function isUpdaterEnabled() {
  return app.isPackaged && process.env.NODE_ENV !== 'development';
}

function log(...args) {
  console.log('[updater]', ...args);
}

function logError(...args) {
  console.error('[updater]', ...args);
}

function createUpdater({ getWindow, send, beforeInstall, allowClose }) {
  let autoUpdater = null;
  let timer = null;
  let startupTimer = null;
  let checking = false;
  let promptedVersion = null;
  let installing = false;

  let state = createUpdateState({
    enabled: isUpdaterEnabled(),
    currentVersion: app.getVersion(),
  });

  const publish = (partial) => {
    state = createUpdateState({
      ...state,
      ...partial,
      enabled: isUpdaterEnabled(),
      currentVersion: app.getVersion(),
    });
    send('update:status', state);
    return state;
  };

  const getStatus = () => state;

  function loadAutoUpdater() {
    if (autoUpdater) return autoUpdater;
    ({ autoUpdater } = require('electron-updater'));
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = {
      info: (...args) => log(...args),
      warn: (...args) => log(...args),
      error: (...args) => logError(...args),
      debug: (...args) => log(...args),
    };

    autoUpdater.on('checking-for-update', () => {
      publish({ status: 'checking', error: null, percent: 0 });
    });
    autoUpdater.on('update-available', (info) => {
      publish({ status: 'available', availableVersion: info.version, error: null, percent: 0 });
    });
    autoUpdater.on('update-not-available', () => {
      publish({ status: 'uptodate', availableVersion: null, error: null, percent: 0 });
    });
    autoUpdater.on('download-progress', (progress) => {
      publish({
        status: 'downloading',
        percent: progress && progress.percent,
        error: null,
      });
    });
    autoUpdater.on('update-downloaded', (info) => {
      publish({
        status: 'ready',
        availableVersion: info.version,
        percent: 100,
        error: null,
      });
      void promptInstall(info.version);
    });
    autoUpdater.on('error', (err) => {
      const message = err && err.message ? err.message : String(err);
      logError(message);
      publish({ status: 'error', error: message });
    });

    return autoUpdater;
  }

  async function promptInstall(version) {
    if (installing) return;
    if (promptedVersion === version) return;
    promptedVersion = version;
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    try {
      const answer = await dialog.showMessageBox(win, {
        type: 'info',
        buttons: ['Reiniciar y actualizar', 'Más tarde'],
        defaultId: 0,
        cancelId: 1,
        title: 'Actualización lista',
        message: `La versión ${version} ya está descargada.`,
        detail:
          'Puedes reiniciar ahora para instalarla, o seguir trabajando. Si eliges Más tarde, se instalará al cerrar la aplicación. Tus datos no se tocan.',
      });
      if (answer.response === 0) await install();
    } catch (err) {
      logError('No se ha podido mostrar el aviso de actualización:', err && err.message ? err.message : err);
    }
  }

  async function check({ silent = true } = {}) {
    if (!isUpdaterEnabled()) {
      return publish({ status: 'disabled', error: null });
    }
    if (state.status === 'ready' || state.status === 'downloading' || checking) {
      return state;
    }

    checking = true;
    publish({ status: 'checking', error: null, percent: 0 });
    try {
      const updater = loadAutoUpdater();
      await updater.checkForUpdates();
      if (state.status === 'checking') {
        publish({ status: 'uptodate', error: null });
      }
      return state;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      logError(message);
      if (silent) {
        // El arranque y las comprobaciones periódicas no molestan si no hay red.
        publish({ status: 'idle', error: null });
      } else {
        publish({ status: 'error', error: message });
      }
      return state;
    } finally {
      checking = false;
    }
  }

  async function install() {
    if (!isUpdaterEnabled()) return { ok: false, error: 'Las actualizaciones solo están disponibles en la aplicación instalada.' };
    if (state.status !== 'ready') return { ok: false, error: 'Todavía no hay ninguna actualización lista para instalar.' };
    if (installing) return { ok: true };
    installing = true;
    try {
      const saved = beforeInstall ? await beforeInstall() : true;
      if (!saved) {
        installing = false;
        return { ok: false, error: 'No se ha podido confirmar el guardado. La actualización se ha aplazado.' };
      }
      if (allowClose) allowClose();
      loadAutoUpdater().quitAndInstall(false, true);
      return { ok: true };
    } catch (err) {
      installing = false;
      const message = err && err.message ? err.message : String(err);
      logError(message);
      publish({ status: 'error', error: message });
      return { ok: false, error: message };
    }
  }

  function start() {
    if (!isUpdaterEnabled()) {
      publish({ status: 'disabled' });
      log('desactivado: la aplicación no está empaquetada o está en desarrollo');
      return;
    }
    loadAutoUpdater();
    startupTimer = setTimeout(() => {
      void check({ silent: true });
    }, STARTUP_DELAY_MS);
    timer = setInterval(() => {
      void check({ silent: true });
    }, CHECK_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    if (startupTimer && typeof startupTimer.unref === 'function') startupTimer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    if (startupTimer) clearTimeout(startupTimer);
    timer = null;
    startupTimer = null;
  }

  return { start, stop, check, install, getStatus };
}

module.exports = { createUpdater, isUpdaterEnabled, CHECK_INTERVAL_MS };
