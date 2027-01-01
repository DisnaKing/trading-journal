const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const db = require('./db');
const { createUpdater } = require('./updater');

const isDev = process.env.NODE_ENV === 'development';

// Sin esto, en desarrollo los datos irian a una carpeta distinta que en la
// version instalada, y pareceria que se han perdido al empaquetar.
app.setName('Trading Journal');

/* ------------------------------------------------------------------
   Rutas de datos. Todo vive en la carpeta de usuario de la app:
     %APPDATA%/Trading Journal/data.json  -> base de datos (JSON)
     %APPDATA%/Trading Journal/media/     -> imagenes copiadas
     %APPDATA%/Trading Journal/backups/   -> copias automaticas (y backups/media)
     %APPDATA%/Trading Journal/config.json -> ajustes de esta instalacion
------------------------------------------------------------------- */
const userDir = () => app.getPath('userData');
const dataFile = () => path.join(userDir(), 'data.json');
const mediaDir = () => path.join(userDir(), 'media');

let mainWindow = null;
const send = (channel, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
};

// Un solo gestor: todo lo que escribe data.json pasa por su cola.
let manager = null;
function getManager() {
  if (!manager) {
    manager = db.createManager({
      userDir: userDir(),
      onExternalStatus: (status) => send('backup:status', status),
      onWarning: (message) => send('backup:warning', message),
      onNotice: (notice) => send('notice:update', notice),
    });
  }
  return manager;
}

// Los errores esperados llegan a la interfaz como texto, no como "Error invoking remote method".
const failure = (err) => ({ ok: false, error: err instanceof db.UserError ? err.message : `Error inesperado: ${err.message}` });

/* ------------------------------------------------------------------
   Protocolo media:// para servir las imagenes guardadas en disco.
   Hace falta porque el renderer corre en http://localhost en desarrollo
   y no puede cargar rutas file:// directamente.
------------------------------------------------------------------- */
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

function registerMediaProtocol() {
  protocol.handle('media', async (request) => {
    const name = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, '');
    const full = path.join(mediaDir(), path.basename(name)); // nunca salir de media/
    if (!full.startsWith(mediaDir())) return new Response('Forbidden', { status: 403 });

    const response = await net.fetch(pathToFileURL(full).toString());
    // En desarrollo la interfaz vive en http://localhost, asi que sin esta
    // cabecera el navegador bloquearia la lectura de las imagenes.
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    return new Response(response.body, { status: response.status, headers });
  });
}

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
};

async function saveMedia(bytes, mime, originalName) {
  await fsp.mkdir(mediaDir(), { recursive: true });
  const ext = EXT_BY_MIME[mime] || path.extname(originalName || '').toLowerCase() || '.png';
  const id = crypto.randomUUID() + ext;
  await fsp.writeFile(path.join(mediaDir(), id), Buffer.from(bytes));
  return `media://local/${id}`;
}

/* ------------------------------- IPC ------------------------------- */
function registerIpc() {
  ipcMain.handle('db:load', async () => {
    try {
      return { ok: true, ...(await getManager().load()) };
    } catch (err) {
      return failure(err);
    }
  });
  ipcMain.handle('db:save', async (_e, data) => {
    try {
      const { warnings } = await getManager().save(data);
      return { ok: true, warnings };
    } catch (err) {
      return failure(err);
    }
  });

  ipcMain.handle('media:save', (_e, payload) => saveMedia(payload.bytes, payload.mime, payload.name));

  ipcMain.handle('media:pick', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Selecciona imagenes',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imagenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'] }],
    });
    if (res.canceled) return [];
    const out = [];
    for (const file of res.filePaths) {
      const buf = await fsp.readFile(file);
      out.push(await saveMedia(buf, null, file));
    }
    return out;
  });

  ipcMain.handle('media:delete', async (_e, url) => {
    try {
      const name = path.basename(new URL(url).pathname);
      await fsp.unlink(path.join(mediaDir(), name));
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('backup:export', async (_e, data) => {
    try {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Elige dónde crear la carpeta de la copia',
        defaultPath: app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled) return { ok: true, canceled: true };
      return { ok: true, path: await getManager().exportTo(res.filePaths[0], data) };
    } catch (err) {
      return failure(err);
    }
  });

  // Todo el proceso va aquí: si se cancela la confirmación no se ha tocado nada.
  ipcMain.handle('backup:import', async (_e, current) => {
    try {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Importar copia de seguridad',
        properties: ['openFile'],
        filters: [{ name: 'Copia de Trading Journal (JSON)', extensions: ['json'] }],
      });
      if (res.canceled) return { ok: true, canceled: true };
      const prepared = await db.readImportFile(res.filePaths[0]);
      const count = (d) => `${(d.trades || []).filter((t) => !t.backtestId).length} operaciones y ${(d.journals || []).length} entradas de diario`;
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['Sustituir', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        title: 'Importar copia',
        message: '¿Sustituir todos los datos actuales?',
        detail:
          `Ahora hay ${count(current || {})}. El fichero trae ${count(prepared.db)}.\n\n` +
          'Antes de sustituir se guarda una copia de lo actual en la carpeta backups.',
      });
      if (answer.response !== 0) return { ok: true, canceled: true };
      const applied = await getManager().applyImport(prepared, current);
      return { ok: true, db: applied.db, warnings: applied.warnings };
    } catch (err) {
      return failure(err);
    }
  });

  ipcMain.handle('notice:dismiss', () => getManager().dismissNotice());
  ipcMain.handle('external:get', () => getManager().getExternal());
  ipcMain.handle('external:choose', async () => {
    try {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Elegir carpeta para una segunda copia',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled) return { ok: true, canceled: true };
      return { ok: true, status: await getManager().setExternal(res.filePaths[0]) };
    } catch (err) {
      return failure(err);
    }
  });
  ipcMain.handle('external:clear', async () => {
    try {
      return { ok: true, status: await getManager().clearExternal() };
    } catch (err) {
      return failure(err);
    }
  });
  ipcMain.handle('external:copyNow', async () => {
    try {
      return { ok: true, status: await getManager().copyNow() };
    } catch (err) {
      return failure(err);
    }
  });

  ipcMain.handle('app:info', () => ({
    dataDir: userDir(),
    dataFile: dataFile(),
    version: app.getVersion(),
    electron: process.versions.electron,
  }));

  ipcMain.handle('app:openDataDir', () => shell.openPath(userDir()));

  ipcMain.handle('update:status', () => updater.getStatus());
  ipcMain.handle('update:check', () => updater.check({ silent: false }));
  ipcMain.handle('update:install', () => updater.install());

  ipcMain.handle('app:confirm', async (_e, opts) => {
    const res = await dialog.showMessageBox({
      type: 'warning',
      buttons: [opts.confirmLabel || 'Eliminar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      title: opts.title || 'Confirmar',
      message: opts.message || '',
      detail: opts.detail || '',
    });
    return res.response === 0;
  });
}

/* ----------------------------- Ventana ----------------------------- */
function createWindow() {
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#000000',
    show: false,
    autoHideMenuBar: true,
    title: 'Trading Journal',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  win.once('ready-to-show', () => win.show());
  guardWindow(win);

  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // Los enlaces externos se abren en el navegador, no dentro de la app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  return win;
}

/* ------------------------------------------------------------------
   Cierre: antes de cerrar se pide a la interfaz que guarde lo pendiente
   (hay un guardado diferido de 400 ms) y se espera a la cola de disco.
   Con tiempos máximos, para que la ventana nunca quede imposible de cerrar.
------------------------------------------------------------------- */
const FLUSH_TIMEOUT_MS = 6000;
const QUEUE_TIMEOUT_MS = 10000;

function askRendererToFlush(win) {
  const wc = win.webContents;
  if (wc.isDestroyed() || wc.isCrashed()) return Promise.resolve(false);
  if (wc.isLoading()) return Promise.resolve(true); // aún no hay nada que guardar
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    const done = (ok) => {
      clearTimeout(timer);
      ipcMain.removeListener('app:flush-done', onDone);
      resolve(ok);
    };
    const onDone = (_e, replyId, ok) => {
      if (replyId === id) done(Boolean(ok));
    };
    const timer = setTimeout(() => done(false), FLUSH_TIMEOUT_MS);
    ipcMain.on('app:flush-done', onDone);
    wc.send('app:flush-request', id);
  });
}

function waitQueue(external = true) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), QUEUE_TIMEOUT_MS);
  });
  return Promise.race([getManager().idle({ external }).then(() => true), timeout]).finally(() => clearTimeout(timer));
}

// Cerrar y recargar pasan por lo mismo: vaciar lo pendiente y, si no se puede confirmar, preguntar.
const guards = new WeakMap();

async function confirmedSaved(win) {
  let saved = (await askRendererToFlush(win)) && (await waitQueue());
  // Mientras se esperaba a la copia externa se ha podido teclear algo: segundo vaciado, ya sin esa espera.
  if (saved) saved = (await askRendererToFlush(win)) && (await waitQueue(false));
  if (saved) return true;
  if (win.isDestroyed()) return false;
  const answer = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Volver a la aplicación', 'Continuar igualmente'],
    defaultId: 0,
    cancelId: 0,
    title: 'Cambios sin guardar',
    message: 'No se ha podido confirmar que los últimos cambios estén guardados.',
    detail: 'Si continúas ahora, puedes perder lo último que has escrito.',
  });
  return answer.response === 1;
}

function guardWindow(win) {
  let approved = false;
  let busy = false;

  // Ejecuta `action` solo si lo pendiente está a salvo o el usuario lo acepta.
  const guarded = (action) => {
    if (busy || win.isDestroyed()) return;
    busy = true;
    confirmedSaved(win)
      .catch(() => true) // un fallo del propio guardián no debe dejar la ventana atrapada
      .then((go) => {
        if (go && !win.isDestroyed()) action();
      })
      .finally(() => {
        busy = false;
      });
  };

  win.on('close', (event) => {
    if (approved) return;
    event.preventDefault();
    guarded(() => {
      approved = true;
      win.close();
    });
  });

  guards.set(win, {
    reload: () => guarded(() => win.webContents.reload()),
    allowClose: () => {
      approved = true;
    },
  });

  // F5 y Ctrl+Mayús+R también recargan: que no se salten el guardián.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    if (key === 'f5' || ((input.control || input.meta) && input.shift && key === 'r')) {
      event.preventDefault();
      guards.get(win)?.reload();
    }
  });
}

const reloadWindow = () => mainWindow && !mainWindow.isDestroyed() && guards.get(mainWindow)?.reload();

const updater = createUpdater({
  getWindow: () => mainWindow,
  send,
  beforeInstall: async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return true;
    return confirmedSaved(mainWindow);
  },
  allowClose: () => {
    if (mainWindow && !mainWindow.isDestroyed()) guards.get(mainWindow)?.allowClose();
  },
});

function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'Archivo', submenu: [{ role: 'quit', label: 'Salir' }] },
      {
        label: 'Editar',
        submenu: [
          { role: 'undo', label: 'Deshacer' },
          { role: 'redo', label: 'Rehacer' },
          { type: 'separator' },
          { role: 'cut', label: 'Cortar' },
          { role: 'copy', label: 'Copiar' },
          { role: 'paste', label: 'Pegar' },
          { role: 'selectAll', label: 'Seleccionar todo' },
        ],
      },
      {
        label: 'Ver',
        submenu: [
          { label: 'Recargar', accelerator: 'CmdOrCtrl+R', click: reloadWindow },
          { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
          { type: 'separator' },
          { role: 'resetZoom', label: 'Zoom normal' },
          { role: 'zoomIn', label: 'Acercar' },
          { role: 'zoomOut', label: 'Alejar' },
          { type: 'separator' },
          { role: 'togglefullscreen', label: 'Pantalla completa' },
        ],
      },
    ])
  );
}

// Una sola instancia: si se vuelve a abrir, enfoca la ventana existente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    registerMediaProtocol();
    registerIpc();
    buildMenu();
    mainWindow = createWindow();
    updater.start();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
