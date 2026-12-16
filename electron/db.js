'use strict';
/* ------------------------------------------------------------------
   Lógica de disco: lectura, guardado, copias, exportar e importar.
   No usa Electron: recibe las carpetas, para poder probarla con carpetas
   temporales. main.js solo la conecta con las ventanas y los diálogos.
------------------------------------------------------------------- */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const KEEP_DAYS = 15;
const EXTERNAL_SUBDIR = 'Trading Journal - copias';
const EXTERNAL_TIMEOUT_MS = 60_000;

// Solo estos nombres entran en la rotación; cualquier otro fichero se respeta.
const BACKUP_NAME = /^data-(\d{4}-\d{2}-\d{2})(-ultima)?\.json$/;

const emptyDb = () => ({
  version: 1,
  accounts: [],
  strategies: [],
  trades: [],
  backtests: [],
  journals: [],
  settings: { locale: 'es-ES', activeAccountId: null },
});

const LISTS = ['accounts', 'trades', 'strategies', 'backtests', 'journals'];

class UserError extends Error {}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = (n) => String(n).padStart(2, '0');
// Fecha local, no UTC: si no, a medianoche el "día" de la copia no coincide con el del usuario.
const dayStamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeStamp = (d) => `${dayStamp(d)}-${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const errText = (err) => (err && err.message) || String(err);

function makeDirs(userDir) {
  return {
    userDir,
    dataFile: path.join(userDir, 'data.json'),
    mediaDir: path.join(userDir, 'media'),
    backupDir: path.join(userDir, 'backups'),
    backupMediaDir: path.join(userDir, 'backups', 'media'),
    configFile: path.join(userDir, 'config.json'),
  };
}

async function ensureDirs(dirs) {
  for (const dir of [dirs.userDir, dirs.mediaDir, dirs.backupDir]) {
    await fsp.mkdir(dir, { recursive: true });
  }
}

const exists = (file) => fsp.access(file).then(() => true, () => false);

// Escribe a .tmp y renombra: si algo falla a medias, el fichero anterior sigue entero.
async function atomicWrite(file, data) {
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, data, 'utf8');
  await fsp.rename(tmp, file);
}

async function atomicCopy(src, dest) {
  const tmp = dest + '.tmp';
  await fsp.copyFile(src, tmp);
  await fsp.rename(tmp, dest);
}

// _recoveredFrom y _loadError son avisos para la interfaz, nunca datos.
function serialize(db) {
  const { _recoveredFrom, _loadError, ...clean } = db;
  return JSON.stringify(clean, null, 2);
}

/* ------------------------------ Lectura ------------------------------ */

/** Devuelve { db, recoveredFrom? }. Lanza si el fallo no es "no existe" ni "JSON inválido". */
async function readDb(dirs) {
  await ensureDirs(dirs);
  let raw;
  try {
    raw = await fsp.readFile(dirs.dataFile, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { db: emptyDb() };
    throw err; // permisos, disco, etc.: no es una base vacía
  }
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^﻿/, ''));
    if (!isObject(parsed)) throw new SyntaxError('no es un objeto');
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    // Corrupto: se aparta una copia en vez de pisarlo sin más. Si no se puede apartar, se aborta.
    const broken = path.join(dirs.backupDir, `corrupto-${Date.now()}.json`);
    await fsp.copyFile(dirs.dataFile, broken);
    return { db: emptyDb(), recoveredFrom: broken };
  }
  delete parsed._recoveredFrom;
  return { db: { ...emptyDb(), ...parsed } };
}

/* ------------------------------ Copias ------------------------------- */

/** Deja los `keep` días más recientes (con sus dos ficheros) y borra los anteriores. */
async function rotate(dir, keep = KEEP_DAYS) {
  const byDay = new Map();
  for (const name of await fsp.readdir(dir)) {
    const m = BACKUP_NAME.exec(name);
    if (m) byDay.set(m[1], [...(byDay.get(m[1]) || []), name]);
  }
  const days = [...byDay.keys()].sort().reverse();
  for (const day of days.slice(keep)) {
    for (const name of byDay.get(day)) await fsp.unlink(path.join(dir, name)).catch(() => {});
  }
}

/**
 * Copia las capturas de src a dest. Los nombres son UUID inmutables, así que
 * con el mismo tamaño se da por copiada. `overwrite: false` nunca pisa nada.
 * `seen` (nombre -> tamaño) evita volver a mirar el destino en cada guardado.
 * Devuelve { copied, errors }.
 */
async function syncMedia(src, dest, { overwrite = true, seen = null } = {}) {
  const result = { copied: 0, errors: [] };
  let entries;
  try {
    entries = await fsp.readdir(src, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return result;
    throw err;
  }
  await fsp.mkdir(dest, { recursive: true });
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.endsWith('.tmp')) continue;
    try {
      const from = path.join(src, entry.name);
      const to = path.join(dest, entry.name);
      const size = (await fsp.stat(from)).size;
      if (seen && seen.get(entry.name) === size) continue;
      const have = await fsp.stat(to).then((s) => s.size, () => null);
      if (have !== null && (have === size || !overwrite)) {
        if (seen) seen.set(entry.name, have);
        continue;
      }
      await atomicCopy(from, to);
      if (seen) seen.set(entry.name, size);
      result.copied++;
    } catch (err) {
      result.errors.push(`${entry.name}: ${errText(err)}`);
    }
  }
  return result;
}

/**
 * Antes del primer guardado del día, deja tal cual estaba data.json en
 * data-FECHA.json: así un borrado por error se puede deshacer.
 */
async function savePreState(dirs, stamp) {
  const daily = path.join(dirs.backupDir, `data-${stamp}.json`);
  const last = path.join(dirs.backupDir, `data-${stamp}-ultima.json`);
  if ((await exists(daily)) || (await exists(last))) return;
  let raw;
  try {
    raw = await fsp.readFile(dirs.dataFile, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  try {
    JSON.parse(raw);
  } catch {
    return; // un fichero roto ya se aparta como corrupto-*; no vale como copia del día
  }
  await atomicWrite(daily, raw);
}

/**
 * Guarda data.json y las copias locales. Un fallo al guardar data.json lanza;
 * un fallo en las copias no lo impide y vuelve como aviso.
 */
async function saveLocal(dirs, db, now, mediaSeen) {
  await ensureDirs(dirs);
  const text = serialize(db);
  const stamp = dayStamp(now());
  const warnings = [];
  const attempt = async (what, fn) => {
    try {
      await fn();
    } catch (err) {
      warnings.push(`${what}: ${errText(err)}`);
    }
  };

  await attempt('Copia del estado anterior', () => savePreState(dirs, stamp));
  await atomicWrite(dirs.dataFile, text);
  await attempt('Copia del día', () => atomicWrite(path.join(dirs.backupDir, `data-${stamp}-ultima.json`), text));
  await attempt('Limpieza de copias antiguas', () => rotate(dirs.backupDir));
  await attempt('Copia de capturas', async () => {
    const r = await syncMedia(dirs.mediaDir, dirs.backupMediaDir, { seen: mediaSeen });
    if (r.errors.length) throw new Error(r.errors.join('; '));
  });
  return { text, warnings };
}

/* --------------------------- Carpeta externa --------------------------- */

function canonical(p) {
  let real;
  try {
    real = fs.realpathSync.native(p);
  } catch {
    real = path.resolve(p);
  }
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/** La copia externa nunca puede ser la carpeta de datos, estar dentro de ella ni contenerla. */
function checkExternalFolder(userDir, folder) {
  if (typeof folder !== 'string' || !folder) throw new UserError('No se ha elegido ninguna carpeta.');
  const a = canonical(folder);
  const b = canonical(userDir);
  if (isInside(a, b) || isInside(b, a)) {
    throw new UserError('Esa carpeta es la de los datos de la aplicación, está dentro de ella o la contiene. Elige otra.');
  }
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/* ------------------------ Exportar e importar ------------------------- */

/** Comprueba que el JSON parece una copia de Trading Journal y lo deja completo. */
function validateImport(parsed) {
  if (!isObject(parsed)) throw new UserError('El fichero no es una copia de Trading Journal.');
  if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.trades)) {
    throw new UserError('El fichero no es una copia de Trading Journal: faltan las cuentas o las operaciones.');
  }
  const db = { ...emptyDb(), ...parsed };
  delete db._recoveredFrom;
  for (const key of LISTS) {
    // Las copias de versiones anteriores pueden no traer alguna lista.
    if (parsed[key] === undefined) {
      db[key] = [];
    } else if (!Array.isArray(parsed[key]) || !parsed[key].every(isObject)) {
      throw new UserError(`El fichero no es válido: "${key}" no es una lista correcta.`);
    }
  }
  db.settings = isObject(parsed.settings) ? { ...emptyDb().settings, ...parsed.settings } : emptyDb().settings;
  if (typeof db.version !== 'number') db.version = 1;
  return db;
}

/** Lee y valida un fichero a importar, sin tocar nada. Admite .json suelto o el data.json de una exportación. */
async function readImportFile(file) {
  let raw;
  try {
    raw = await fsp.readFile(file, 'utf8');
  } catch (err) {
    throw new UserError(`No se ha podido leer el fichero: ${errText(err)}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    throw new UserError('El fichero no es un JSON válido. No se ha cambiado nada.');
  }
  // Las capturas van al lado: media/ junto a una exportación o a un fichero de backups/.
  return { db: validateImport(parsed), mediaSrc: path.join(path.dirname(file), 'media') };
}

const sameDir = (a, b) => canonical(a) === canonical(b);

/** Guarda el estado actual antes de sustituirlo y trae las capturas que falten. */
async function applyImport(dirs, prepared, currentDb, now) {
  await ensureDirs(dirs);
  const target = path.join(dirs.backupDir, `antes-de-importar-${timeStamp(now())}.json`);
  try {
    if (currentDb) {
      await atomicWrite(target, serialize(currentDb));
    } else if (await exists(dirs.dataFile)) {
      await atomicCopy(dirs.dataFile, target);
    }
  } catch (err) {
    throw new UserError(`No se ha podido guardar una copia del estado actual, así que no se ha importado nada (${errText(err)}).`);
  }
  const warnings = [];
  if (!sameDir(prepared.mediaSrc, dirs.mediaDir)) {
    try {
      const r = await syncMedia(prepared.mediaSrc, dirs.mediaDir, { overwrite: false });
      if (r.errors.length) warnings.push(`No se han podido copiar ${r.errors.length} capturas.`);
    } catch (err) {
      warnings.push(`No se han podido copiar las capturas: ${errText(err)}`);
    }
  }
  return { db: prepared.db, safetyCopy: target, warnings };
}

async function exportTo(dirs, parent, db, now) {
  const info = await fsp.stat(parent).catch(() => null);
  if (!info || !info.isDirectory()) throw new UserError('La carpeta elegida no existe.');
  let out = path.join(parent, `trading-journal-${timeStamp(now())}`);
  for (let n = 2; await exists(out); n++) out = path.join(parent, `trading-journal-${timeStamp(now())}-${n}`);
  await fsp.mkdir(out);
  await atomicWrite(path.join(out, 'data.json'), serialize(db));
  const r = await syncMedia(dirs.mediaDir, path.join(out, 'media'));
  if (r.errors.length) throw new UserError(`La exportación está incompleta: ${r.errors.join('; ')}`);
  return out;
}

/* ------------------------------ Gestor ------------------------------- */

/**
 * Reúne el estado (cola de guardado, carpeta externa) de una carpeta de datos.
 * Todo lo que toca data.json pasa por una sola cola; la copia externa va por
 * otra aparte, para que una carpeta lenta o ausente no retrase el guardado.
 */
function createManager({ userDir, now = () => new Date(), onExternalStatus = () => {} }) {
  const dirs = makeDirs(userDir);
  let chain = Promise.resolve();
  const enqueue = (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };

  let blocked = null; // motivo por el que no se puede guardar (lectura fallida)
  const localSeen = new Map();
  let extSeen = new Map();
  let extChain = Promise.resolve();
  let extQueued = null;
  let config = null;
  let extBusy = false;
  let extError = null;

  async function loadConfig() {
    if (config) return config;
    try {
      const parsed = JSON.parse(await fsp.readFile(dirs.configFile, 'utf8'));
      config = isObject(parsed) ? parsed : {};
    } catch {
      config = {};
    }
    return config;
  }
  // Se llama desde dos colas distintas; en serie para no pisar el .tmp.
  let configChain = Promise.resolve();
  function saveConfig() {
    const run = configChain.then(async () => {
      await ensureDirs(dirs);
      await atomicWrite(dirs.configFile, JSON.stringify(config, null, 2));
    });
    configChain = run.catch(() => {});
    return run;
  }

  function externalStatus() {
    const folder = (config && config.externalFolder) || null;
    return {
      folder,
      copyDir: folder ? path.join(folder, EXTERNAL_SUBDIR) : null,
      lastOk: (config && config.externalLastOk) || null,
      error: extError,
      busy: extBusy,
    };
  }
  const publish = () => onExternalStatus(externalStatus());

  // Una pasada de copia externa con el contenido ya serializado.
  async function runExternal(text) {
    await loadConfig();
    const base = config.externalFolder;
    if (!base) return;
    extBusy = true;
    publish();
    try {
      await withTimeout(
        (async () => {
          const info = await fsp.stat(base).catch(() => null);
          if (!info || !info.isDirectory()) throw new Error('La carpeta no está disponible. Comprueba que existe y que el disco o la nube están conectados.');
          const dest = path.join(base, EXTERNAL_SUBDIR);
          await fsp.mkdir(dest, { recursive: true });
          const stamp = dayStamp(now());
          const daily = path.join(dest, `data-${stamp}.json`);
          const localDaily = path.join(dirs.backupDir, `data-${stamp}.json`);
          if (!(await exists(daily)) && (await exists(localDaily))) await atomicCopy(localDaily, daily);
          await atomicWrite(path.join(dest, `data-${stamp}-ultima.json`), text);
          await rotate(dest);
          const r = await syncMedia(dirs.mediaDir, path.join(dest, 'media'), { seen: extSeen });
          if (r.errors.length) throw new Error(`No se han podido copiar ${r.errors.length} capturas (${r.errors[0]}).`);
        })(),
        EXTERNAL_TIMEOUT_MS,
        'La carpeta tarda demasiado en responder.'
      );
      config.externalLastOk = now().toISOString();
      extError = null;
      await saveConfig().catch(() => {});
    } catch (err) {
      extError = errText(err);
    } finally {
      extBusy = false;
      publish();
    }
  }

  // Si llegan varios guardados mientras se copia, solo importa el último.
  function queueExternal(text) {
    const first = extQueued === null;
    extQueued = text;
    if (!first) return;
    extChain = extChain.then(() => {
      const latest = extQueued;
      extQueued = null;
      return runExternal(latest);
    });
  }

  return {
    dirs,

    async load() {
      return enqueue(async () => {
        try {
          const result = await readDb(dirs);
          blocked = null;
          return result;
        } catch (err) {
          blocked = `No se ha podido leer data.json: ${errText(err)}`;
          throw new UserError(blocked);
        }
      });
    },

    /** Guarda y devuelve { warnings }. La copia externa no se espera. */
    save(db) {
      return enqueue(async () => {
        if (blocked) throw new UserError(`No se guarda para no pisar datos que no se han podido leer. ${blocked}`);
        if (!isObject(db) || LISTS.some((k) => !Array.isArray(db[k]))) throw new UserError('Los datos a guardar no son válidos.');
        const { text, warnings } = await saveLocal(dirs, db, now, localSeen);
        queueExternal(text);
        return { warnings };
      });
    },

    /** Espera a que acabe lo que haya en la cola de guardado. */
    idle() {
      return chain.catch(() => {});
    },

    async getExternal() {
      await loadConfig();
      return externalStatus();
    },

    async setExternal(folder) {
      await loadConfig();
      checkExternalFolder(dirs.userDir, folder);
      const info = await fsp.stat(folder).catch(() => null);
      if (!info || !info.isDirectory()) throw new UserError('La carpeta elegida no existe.');
      config.externalFolder = folder;
      config.externalLastOk = null;
      extError = null;
      extSeen = new Map();
      await saveConfig();
      return this.copyNow();
    },

    async clearExternal() {
      await loadConfig();
      delete config.externalFolder;
      delete config.externalLastOk;
      extError = null;
      await saveConfig();
      publish();
      return externalStatus();
    },

    /** Copia ahora el estado de data.json a la carpeta externa y espera el resultado. */
    async copyNow() {
      await loadConfig();
      if (!config.externalFolder) throw new UserError('No hay ninguna carpeta elegida para la segunda copia.');
      const text = await enqueue(() => fsp.readFile(dirs.dataFile, 'utf8')).catch(() => null);
      if (text === null) throw new UserError('Todavía no hay datos guardados que copiar.');
      const run = extChain.then(() => runExternal(text));
      extChain = run;
      await run;
      return externalStatus();
    },

    exportTo: (parent, db) => enqueue(() => exportTo(dirs, parent, db, now)),
    applyImport: (prepared, currentDb) => enqueue(() => applyImport(dirs, prepared, currentDb, now)),
  };
}

module.exports = {
  EXTERNAL_SUBDIR,
  KEEP_DAYS,
  UserError,
  emptyDb,
  dayStamp,
  makeDirs,
  readDb,
  saveLocal,
  rotate,
  syncMedia,
  checkExternalFolder,
  validateImport,
  readImportFile,
  applyImport,
  exportTo,
  createManager,
};
