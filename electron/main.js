const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const isDev = process.env.NODE_ENV === 'development';

// Sin esto, en desarrollo los datos irian a una carpeta distinta que en la
// version instalada, y pareceria que se han perdido al empaquetar.
app.setName('Trading Journal');

/* ------------------------------------------------------------------
   Rutas de datos. Todo vive en la carpeta de usuario de la app:
     %APPDATA%/Trading Journal/data.json  -> base de datos (JSON)
     %APPDATA%/Trading Journal/media/     -> imagenes copiadas
     %APPDATA%/Trading Journal/backups/   -> copias automaticas
------------------------------------------------------------------- */
const userDir = () => app.getPath('userData');
const dataFile = () => path.join(userDir(), 'data.json');
const mediaDir = () => path.join(userDir(), 'media');
const backupDir = () => path.join(userDir(), 'backups');

function ensureDirs() {
  for (const dir of [userDir(), mediaDir(), backupDir()]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

const EMPTY_DB = {
  version: 1,
  accounts: [],
  strategies: [],
  trades: [],
  backtests: [],
  journals: [],
  settings: { locale: 'es-ES', activeAccountId: null },
};

async function readDb() {
  ensureDirs();
  try {
    const raw = await fsp.readFile(dataFile(), 'utf8');
    return { ...EMPTY_DB, ...JSON.parse(raw) };
  } catch (err) {
    if (err.code === 'ENOENT') return EMPTY_DB;
    // El fichero existe pero esta corrupto: lo apartamos en vez de pisarlo.
    const broken = path.join(backupDir(), `corrupto-${Date.now()}.json`);
    try { await fsp.copyFile(dataFile(), broken); } catch {}
    return { ...EMPTY_DB, _recoveredFrom: broken };
  }
}

// Escritura atomica: primero a .tmp y luego rename, para no quedarse
// con un JSON a medias si la app se cierra durante el guardado.
async function writeDb(db) {
  ensureDirs();
  const tmp = dataFile() + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
  await fsp.rename(tmp, dataFile());
  return true;
}

// Una copia por dia, conservando las 15 mas recientes.
async function rollingBackup(db) {
  try {
    ensureDirs();
    const stamp = new Date().toISOString().slice(0, 10);
    const target = path.join(backupDir(), `data-${stamp}.json`);
    if (fs.existsSync(target)) return;
    await fsp.writeFile(target, JSON.stringify(db), 'utf8');
    const files = (await fsp.readdir(backupDir()))
      .filter((f) => f.startsWith('data-'))
      .sort()
      .reverse();
    for (const old of files.slice(15)) {
      await fsp.unlink(path.join(backupDir(), old)).catch(() => {});
    }
  } catch {}
}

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
  ensureDirs();
  const ext = EXT_BY_MIME[mime] || path.extname(originalName || '').toLowerCase() || '.png';
  const id = crypto.randomUUID() + ext;
  await fsp.writeFile(path.join(mediaDir(), id), Buffer.from(bytes));
  return `media://local/${id}`;
}

/* ------------------------------- IPC ------------------------------- */
function registerIpc() {
  ipcMain.handle('db:load', () => readDb());
  ipcMain.handle('db:save', async (_e, db) => {
    await writeDb(db);
    rollingBackup(db);
    return true;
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

  ipcMain.handle('backup:export', async (_e, db) => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const res = await dialog.showSaveDialog({
      title: 'Exportar copia de seguridad',
      defaultPath: path.join(app.getPath('documents'), `trading-journal-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled) return null;
    await fsp.writeFile(res.filePath, JSON.stringify(db, null, 2), 'utf8');
    return res.filePath;
  });

  ipcMain.handle('backup:import', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Importar copia de seguridad',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled) return null;
    const raw = await fsp.readFile(res.filePaths[0], 'utf8');
    return JSON.parse(raw);
  });

  ipcMain.handle('app:info', () => ({
    dataDir: userDir(),
    dataFile: dataFile(),
    version: app.getVersion(),
    electron: process.versions.electron,
  }));

  ipcMain.handle('app:openDataDir', () => shell.openPath(userDir()));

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
          { role: 'reload', label: 'Recargar' },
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
  let mainWindow = null;

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    ensureDirs();
    registerMediaProtocol();
    registerIpc();
    buildMenu();
    mainWindow = createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
