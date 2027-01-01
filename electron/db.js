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
// Al cerrar solo se espera un momento a la copia externa: lo local ya está a salvo.
const EXTERNAL_IDLE_MS = 5_000;

// Solo estos nombres entran en la rotación; cualquier otro fichero se respeta.
const BACKUP_NAME = /^data-(\d{4}-\d{2}-\d{2})(-ultima)?\.json$/;

const emptyDb = () => ({
  version: 3,
  accounts: [],
  strategies: [],
  trades: [],
  missedTrades: [],
  backtests: [],
  journals: [],
  instruments: [],
  csvMappings: [],
  settings: { locale: 'es-ES', activeAccountId: null },
});

const LISTS = ['accounts', 'trades', 'strategies', 'backtests', 'journals', 'instruments', 'csvMappings', 'missedTrades'];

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
    // Fecha de la última copia externa: aparte de config.json, que solo cambia cuando el usuario lo cambia.
    externalStateFile: path.join(userDir, 'copia-externa.json'),
    // Qué copias "ultima" hay que apartar antes de pisarlas (sobrevive a cerrar la app).
    rescueMarker: path.join(userDir, 'rescate-pendiente.json'),
  };
}

async function ensureDirs(dirs) {
  for (const dir of [dirs.userDir, dirs.mediaDir, dirs.backupDir]) {
    await fsp.mkdir(dir, { recursive: true });
  }
}

const exists = (file) => fsp.access(file).then(() => true, () => false);

const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// En Windows un antivirus o la nube pueden bloquear el rename unos instantes.
async function renameRetry(from, to) {
  const waits = [25, 75, 200];
  for (let i = 0; ; i++) {
    try {
      return await fsp.rename(from, to);
    } catch (err) {
      if (!RETRY_CODES.has(err.code) || i >= waits.length) throw err;
      await sleep(waits[i]);
    }
  }
}

// Un fichero bloqueado un instante (antivirus, nube) no es un fichero roto: se reintenta antes de rendirse.
async function retryBusy(fn) {
  const waits = [25, 75, 200];
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (!RETRY_CODES.has(err.code) || i >= waits.length) throw err;
      await sleep(waits[i]);
    }
  }
}
const readRetry = (file) => retryBusy(() => fsp.readFile(file, 'utf8'));

async function syncFile(file, flag) {
  const handle = await fsp.open(file, flag);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// El temporal lleva una etiqueta si varias pasadas pueden coincidir (copia externa); `check`
// se llama justo antes del rename y puede abortar una pasada que ya se dio por perdida.
const tmpName = (file, tag) => file + (tag ? `.${tag}` : '') + '.tmp';

// Escribe a .tmp, lo fuerza a disco y renombra: si algo falla a medias, el fichero anterior sigue entero.
async function atomicWrite(file, data, { tag = '', check = null } = {}) {
  const tmp = tmpName(file, tag);
  try {
    const handle = await fsp.open(tmp, 'w');
    try {
      await handle.writeFile(data, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (check) check();
    await renameRetry(tmp, file);
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {});
    throw err;
  }
}

async function atomicCopy(src, dest, { tag = '', check = null } = {}) {
  const tmp = tmpName(dest, tag);
  try {
    await retryBusy(() => fsp.copyFile(src, tmp));
    await fsp.chmod(tmp, 0o666); // si el origen es de solo lectura, el temporal no puede serlo
    await syncFile(tmp, 'r+');
    if (check) check();
    await renameRetry(tmp, dest);
  } catch (err) {
    await fsp.unlink(tmp).catch(() => {});
    throw err;
  }
}

// _recoveredFrom y _loadError son avisos para la interfaz, nunca datos.
function serialize(db) {
  const { _recoveredFrom, _loadError, ...clean } = db;
  return JSON.stringify(clean, null, 2);
}

/* ------------------------------ Lectura ------------------------------ */

/** Copias de backups/ de la más reciente a la más antigua (la "ultima" gana a la del estado anterior del mismo día). */
async function backupCandidates(dirs) {
  const found = [];
  for (const name of await fsp.readdir(dirs.backupDir).catch(() => [])) {
    const m = BACKUP_NAME.exec(name);
    if (m) found.push({ key: m[1] + (m[2] ? '1' : '0'), file: path.join(dirs.backupDir, name) });
  }
  return found.sort((a, b) => (a.key < b.key ? 1 : -1)).map((c) => c.file);
}

/** ¿Tiene data.json la forma de una base? Una lista que falta (versiones antiguas) no es un daño. */
function isStoredDb(value) {
  return isObject(value) && LISTS.every((k) => value[k] === undefined || Array.isArray(value[k]));
}

/** La copia legible más reciente: si la última está rota, se pasa a la siguiente. */
async function isValidBackup(file) {
  try {
    return isStoredDb(JSON.parse((await readRetry(file)).replace(/^\uFEFF/, '')));
  } catch {
    return false; // ilegible o inválido: para elegir qué señalar da igual
  }
}

async function firstValidBackup(files) {
  for (const file of files) if (await isValidBackup(file)) return file;
  return null;
}

/**
 * Devuelve { db, recoveredFrom?, missing? }. Lanza si el fallo no es "no existe"
 * ni "JSON inválido". `known`: copia apartada en un arranque anterior; si el
 * fichero roto es el mismo, no se aparta otra vez.
 */
async function readDb(dirs, known = null) {
  await ensureDirs(dirs);
  let raw;
  try {
    raw = await readRetry(dirs.dataFile);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // permisos, disco, etc.: no es una base vacía
    return { db: emptyDb(), missing: true };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!isObject(parsed)) throw new SyntaxError('no es un objeto');
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    // Corrupto: se aparta una copia en vez de pisarlo sin más. Si no se puede apartar, se aborta.
    if (known && (await fsp.readFile(known, 'utf8').catch(() => null)) === raw) return { db: emptyDb(), recoveredFrom: known };
    const broken = path.join(dirs.backupDir, `corrupto-${Date.now()}.json`);
    await fsp.copyFile(dirs.dataFile, broken);
    return { db: emptyDb(), recoveredFrom: broken };
  }
  delete parsed._recoveredFrom;
  // Sin versión explícita es una base antigua: no heredar la versión vigente de emptyDb.
  return { db: { ...emptyDb(), ...parsed, version: typeof parsed.version === 'number' ? parsed.version : 1 } };
}

/** Estricto: lo que llega de la interfaz para guardar debe traer las listas principales.
 *  instruments y csvMappings pueden faltar (bases de la versión 1 aún en memoria). */
function looksLikeDb(value) {
  const required = ['accounts', 'trades', 'strategies', 'backtests', 'journals'];
  return isObject(value) && required.every((k) => Array.isArray(value[k]));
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
async function syncMedia(src, dest, { overwrite = true, seen = null, only = null, tag = '', check = null } = {}) {
  const result = { copied: 0, errors: [] };
  let names;
  if (only) {
    names = [...only];
  } else {
    try {
      names = (await fsp.readdir(src, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
    } catch (err) {
      if (err.code === 'ENOENT') return result;
      throw err;
    }
  }
  let madeDest = false;
  for (const name of names) {
    if (name.endsWith('.tmp')) continue;
    if (check) check();
    try {
      const from = path.join(src, name);
      const stat = await fsp.stat(from).catch((err) => (only && err.code === 'ENOENT' ? null : Promise.reject(err)));
      if (!stat || !stat.isFile()) continue;
      const size = stat.size;
      if (seen && seen.get(name) === size) continue;
      if (!madeDest) {
        await fsp.mkdir(dest, { recursive: true });
        madeDest = true;
      }
      const to = path.join(dest, name);
      const have = await fsp.stat(to).then((x) => x.size, () => null);
      if (have !== null && (have === size || !overwrite)) {
        if (seen) seen.set(name, have);
        continue;
      }
      await atomicCopy(from, to, { tag, check });
      if (seen) seen.set(name, size);
      result.copied++;
    } catch (err) {
      result.errors.push(`${name}: ${errText(err)}`);
    }
  }
  return result;
}

/**
 * Aparta un fichero con un nombre que no rota (rescate-FECHA-HORA.json) antes de
 * pisarlo. Devuelve la ruta del rescate, o null si no existía. Lanza si no se puede apartar.
 */
async function setAside(file, dir, now, opts = {}) {
  if (!(await exists(file))) return null;
  const base = `rescate-${timeStamp(now())}`;
  let target = path.join(dir, `${base}.json`);
  for (let n = 2; await exists(target); n++) target = path.join(dir, `${base}-${n}.json`);
  await atomicCopy(file, target, opts);
  // El rescate conserva la fecha de lo que contiene: así se sabe cuál es más reciente.
  const info = await fsp.stat(file).catch(() => null);
  if (info) await fsp.utimes(target, info.atime, info.mtime).catch(() => {});
  return target;
}

/**
 * Antes del primer guardado del día, deja tal cual estaba data.json en
 * data-FECHA.json: así un borrado por error se puede deshacer. Si la escritura
 * falla, el contenido se guarda en ctx.pre y se reintenta en el guardado siguiente
 * (data.json ya habrá cambiado para entonces).
 */
async function savePreState(dirs, stamp, ctx) {
  const daily = path.join(dirs.backupDir, `data-${stamp}.json`);
  const last = path.join(dirs.backupDir, `data-${stamp}-ultima.json`);
  if (ctx.pre && ctx.pre.stamp !== stamp) ctx.pre = null;
  if (await exists(daily)) {
    ctx.pre = null;
    return;
  }
  if (!ctx.pre) {
    if (await exists(last)) return;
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
    ctx.pre = { stamp, raw };
  }
  await atomicWrite(daily, ctx.pre.raw);
  ctx.pre = null;
}

/**
 * Guarda data.json y la copia "ultima" del día. Un fallo al guardar data.json
 * lanza; un fallo en las copias no lo impide y vuelve como aviso. Las capturas
 * se copian aparte (otra cola), para no retener el guardado.
 * ctx = { pre, rescue }: rescue indica que la "ultima" de hoy puede ser lo último
 * bueno (arranque con data.json corrupto o ausente) y se aparta antes de pisarla.
 */
async function saveLocal(dirs, db, now, ctx = { pre: null, rescue: false }) {
  await ensureDirs(dirs);
  const text = serialize(db);
  const stamp = dayStamp(now());
  const warnings = [];
  const attempt = async (what, fn) => {
    try {
      await fn();
      return true;
    } catch (err) {
      warnings.push(`${what}: ${errText(err)}`);
      return false;
    }
  };

  await attempt('Copia del estado anterior', () => savePreState(dirs, stamp, ctx));
  const ultima = path.join(dirs.backupDir, `data-${stamp}-ultima.json`);
  let canOverwrite = true;
  let rescuePath = null;
  if (ctx.rescue) {
    canOverwrite = await attempt('No se ha pisado la copia del día porque no se ha podido apartar', async () => {
      rescuePath = await setAside(ultima, dirs.backupDir, now);
    });
  }
  await atomicWrite(dirs.dataFile, text);
  const savedAt = now().toISOString(); // fecha del contenido: sirve para saber si la copia externa va atrasada
  if (canOverwrite) await attempt('Copia del día', () => atomicWrite(ultima, text));
  await attempt('Limpieza de copias antiguas', () => rotate(dirs.backupDir));
  return { text, warnings, savedAt, rescued: ctx.rescue && canOverwrite, rescuePath };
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

const EMPTY_RISK = {
  maxRiskPerTradePct: null,
  maxRiskPerTradeAmount: null,
  minRiskReward: null,
  maxTradesPerDay: null,
  maxDailyLossPct: null,
  maxConsecutiveLosses: null,
};
const hasId = (v) => isObject(v) && ((typeof v.id === 'string' && v.id !== '') || typeof v.id === 'number');
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Comprueba que el JSON parece una copia de Trading Journal y lo deja completo:
 * la interfaz da por hechos varios campos (listas de etiquetas, imágenes, pasos...)
 * y un fichero incompleto no debe dejar la pantalla en blanco.
 */
function validateImport(parsed) {
  if (!isObject(parsed)) throw new UserError('El fichero no es una copia de Trading Journal.');
  if (!Array.isArray(parsed.accounts) || !Array.isArray(parsed.trades)) {
    throw new UserError('El fichero no es una copia de Trading Journal: faltan las cuentas o las operaciones.');
  }
  const out = { ...emptyDb(), ...parsed };
  delete out._recoveredFrom;
  for (const key of LISTS) {
    // Las copias de versiones anteriores pueden no traer alguna lista.
    if (parsed[key] === undefined) {
      out[key] = [];
    } else if (!Array.isArray(parsed[key])) {
      throw new UserError(`El fichero no es válido: "${key}" no es una lista.`);
    } else if (!parsed[key].every(hasId)) {
      throw new UserError(`El fichero no es válido: hay elementos de "${key}" sin identificador.`);
    }
  }
  out.trades = out.trades.map((t) => ({
    ...t,
    images: list(t.images),
    tags: list(t.tags),
    stepsFollowed: list(t.stepsFollowed),
    mistakeTags: list(t.mistakeTags),
  }));
  out.instruments = list(out.instruments);
  out.csvMappings = list(out.csvMappings);
  out.missedTrades = list(out.missedTrades).map((t) => ({ ...t, images: list(t.images), tags: list(t.tags) }));
  out.strategies = out.strategies.map((st) => ({
    ...st,
    steps: list(st.steps),
    risk: { ...EMPTY_RISK, ...(isObject(st.risk) ? st.risk : {}) },
  }));
  out.journals = out.journals.map((j) => {
    if (j.blocks !== undefined && (!Array.isArray(j.blocks) || !j.blocks.every(hasId))) {
      throw new UserError('El fichero no es válido: hay bloques de un diario sin identificador.');
    }
    const blocks = list(j.blocks).map((b) => (b.type === 'checklist' ? { ...b, items: list(b.items) } : b));
    return { ...j, tags: list(j.tags), blocks, preSession: list(j.preSession) };
  });
  const defaults = emptyDb().settings;
  const settings = isObject(parsed.settings) ? parsed.settings : {};
  out.settings = {
    ...defaults,
    ...settings,
    locale: typeof settings.locale === 'string' ? settings.locale : defaults.locale,
    activeAccountId: typeof settings.activeAccountId === 'string' ? settings.activeAccountId : null,
  };
  // Una copia antigua no trae versión: hay que dejarla en 1 para que la interfaz migre.
  out.version = typeof parsed.version === 'number' ? parsed.version : 1;
  return out;
}

/** Nombres de las capturas que cita el JSON (media://local/NOMBRE), sin rutas. */
function citedMedia(db) {
  const names = new Set();
  for (const m of JSON.stringify(db).matchAll(/media:\/\/local\/([^"\\\s]+)/g)) {
    let name = m[1];
    try {
      name = decodeURIComponent(name);
    } catch {}
    name = path.basename(name.replace(/\\/g, '/'));
    if (name && name !== '.' && name !== '..') names.add(name);
  }
  return names;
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
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new UserError('El fichero no es un JSON válido. No se ha cambiado nada.');
  }
  // Las capturas van al lado: media/ junto a una exportación o a un fichero de backups/.
  return { db: validateImport(parsed), mediaSrc: path.join(path.dirname(file), 'media') };
}

const sameDir = (a, b) => canonical(a) === canonical(b);

/** Guarda el estado actual antes de sustituirlo y trae las capturas citadas que falten. */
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
      // Solo las que cita el fichero: nada de traer capturas ajenas que haya al lado.
      const r = await syncMedia(prepared.mediaSrc, dirs.mediaDir, { overwrite: false, only: citedMedia(prepared.db) });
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

/** Espera a una promesa como mucho `ms`; si no acaba, sigue sin error. */
function softWait(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Reúne el estado (cola de guardado, carpeta externa) de una carpeta de datos.
 * Todo lo que toca data.json pasa por una sola cola. La copia externa y la copia
 * de capturas van por colas aparte: una carpeta lenta o ausente no retrasa el guardado.
 */
function createManager({
  userDir,
  now = () => new Date(),
  onExternalStatus = () => {},
  onWarning = () => {},
  onNotice = () => {},
  externalIdleMs = EXTERNAL_IDLE_MS,
  externalTimeoutMs = EXTERNAL_TIMEOUT_MS,
}) {
  const dirs = makeDirs(userDir);
  let chain = Promise.resolve();
  const enqueue = (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };

  let blocked = null; // motivo por el que no se puede guardar (lectura fallida)
  const ctx = { pre: null, rescue: false };
  let rescueExternal = false;
  // Aviso de recuperación: sigue hasta que se importa algo o se descarta, aunque se reabra la app.
  let notice = null;
  let pristine = false; // aún no se ha guardado nada desde que se detectó el problema
  const localSeen = new Map();
  let extSeen = new Map();
  let extChain = Promise.resolve();
  let extQueued = null;
  let extPass = 0;
  let mediaChain = Promise.resolve();
  let mediaQueued = false;
  let mediaWarning = null;
  let config = null;
  let configError = null;
  let extLastOk = null;
  let extBusy = false;
  let extError = null;
  let catchUp = Promise.resolve();

  // Solo ENOENT significa "sin configurar". Cualquier otro fallo se avisa y no se toca el fichero.
  let configLoading = null;
  function loadConfig() {
    if (!configLoading) configLoading = readConfig();
    return configLoading;
  }
  async function readConfig() {
    config = {};
    configError = null;
    try {
      const parsed = JSON.parse(await fsp.readFile(dirs.configFile, 'utf8'));
      if (!isObject(parsed)) throw new Error('no es un objeto');
      config = parsed;
    } catch (err) {
      if (err.code !== 'ENOENT') {
        configError = `No se puede leer config.json (${errText(err)}). La segunda copia está parada; arréglalo o bórralo y vuelve a elegir la carpeta.`;
      }
    }
    try {
      const state = JSON.parse(await fsp.readFile(dirs.externalStateFile, 'utf8'));
      if (isObject(state) && typeof state.lastOk === 'string') extLastOk = state.lastOk;
    } catch {}
    return config;
  }
  // El usuario puede haber arreglado el fichero desde que se avisó.
  async function reloadConfig() {
    configLoading = null;
    await loadConfig();
    if (configError) throw new UserError(configError);
  }

  // Se llama desde dos colas distintas; en serie para no pisar el .tmp.
  let configChain = Promise.resolve();
  const inConfigChain = (fn) => {
    const run = configChain.then(fn);
    configChain = run.catch(() => {});
    return run;
  };
  const saveConfig = () =>
    inConfigChain(async () => {
      await ensureDirs(dirs);
      await atomicWrite(dirs.configFile, JSON.stringify(config, null, 2));
    });
  const saveExternalState = () =>
    inConfigChain(() => atomicWrite(dirs.externalStateFile, JSON.stringify({ lastOk: extLastOk })));

  // Marca de rescate y aviso pendientes: duran aunque se cierre la app antes de guardar.
  const saveMarker = () =>
    inConfigChain(async () => {
      if (!ctx.rescue && !rescueExternal && !notice) return fsp.rm(dirs.rescueMarker, { force: true });
      await atomicWrite(
        dirs.rescueMarker,
        JSON.stringify({ local: ctx.rescue, external: rescueExternal, notice, pristine })
      );
    }).catch(() => {});
  async function loadMarker() {
    try {
      const m = JSON.parse(await fsp.readFile(dirs.rescueMarker, 'utf8'));
      ctx.rescue = Boolean(m.local);
      rescueExternal = Boolean(m.external);
      notice = isObject(m.notice) ? m.notice : null;
      pristine = Boolean(m.pristine);
    } catch {}
  }

  function externalStatus() {
    const folder = (config && config.externalFolder) || null;
    return {
      folder,
      copyDir: folder ? path.join(folder, EXTERNAL_SUBDIR) : null,
      lastOk: extLastOk,
      error: extError,
      configError,
      busy: extBusy,
    };
  }
  const publish = () => onExternalStatus(externalStatus());

  /**
   * Una pasada de copia externa. `item.at` es la fecha del contenido que se copia.
   * Cada pasada usa temporales propios, y si se da por perdida (tiempo agotado) no escribe
   * después encima de una más nueva.
   */
  async function runExternal(item) {
    await loadConfig();
    const base = config.externalFolder;
    if (!base || configError) return;
    const pass = ++extPass;
    const opts = {
      tag: `p${pass}`,
      check: () => {
        if (pass !== extPass) throw new Error('Pasada abandonada por una más nueva.');
      },
    };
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
          if (!(await exists(daily)) && (await exists(localDaily))) await atomicCopy(localDaily, daily, opts);
          const ultima = path.join(dest, `data-${stamp}-ultima.json`);
          // Si no se puede apartar la anterior, esta pasada falla sin pisarla.
          if (rescueExternal) await setAside(ultima, dest, now, opts);
          await atomicWrite(ultima, item.text, opts);
          if (rescueExternal) {
            rescueExternal = false;
            void saveMarker();
          }
          opts.check();
          await rotate(dest);
          const r = await syncMedia(dirs.mediaDir, path.join(dest, 'media'), { seen: extSeen, ...opts });
          if (r.errors.length) throw new Error(`No se han podido copiar ${r.errors.length} capturas (${r.errors[0]}).`);
        })(),
        externalTimeoutMs,
        'La carpeta tarda demasiado en responder.'
      );
      extLastOk = item.at;
      extError = null;
      void saveExternalState().catch(() => {});
    } catch (err) {
      if (pass === extPass) extError = errText(err);
    } finally {
      if (pass === extPass) {
        extBusy = false;
        publish();
      }
    }
  }

  // Si llegan varios guardados mientras se copia, solo importa el último.
  function queueExternal(text, at) {
    const first = extQueued === null;
    extQueued = { text, at };
    if (!first) return;
    extChain = extChain.then(() => {
      const latest = extQueued;
      extQueued = null;
      return runExternal(latest);
    });
  }

  // Capturas: copia local en su propia cola; el aviso solo se emite cuando cambia.
  function queueLocalMedia() {
    if (mediaQueued) return;
    mediaQueued = true;
    mediaChain = mediaChain.then(async () => {
      mediaQueued = false;
      let warning = null;
      try {
        const r = await syncMedia(dirs.mediaDir, dirs.backupMediaDir, { seen: localSeen });
        if (r.errors.length) warning = `Copia de capturas: ${r.errors.join('; ')}`;
      } catch (err) {
        warning = `Copia de capturas: ${errText(err)}`;
      }
      if (warning !== mediaWarning) {
        mediaWarning = warning;
        onWarning(warning);
      }
    });
  }

  // Al arrancar, si la copia externa se quedó atrasada (nube desconectada al cerrar), se pone al día.
  async function catchUpExternal() {
    try {
      await loadConfig();
      if (!config.externalFolder || configError) return;
      const raw = await fsp.readFile(dirs.dataFile, 'utf8');
      if (!isStoredDb(JSON.parse(raw))) return;
      const modified = (await fsp.stat(dirs.dataFile)).mtime;
      if (!extLastOk || Date.parse(extLastOk) < Math.floor(modified.getTime())) queueExternal(raw, modified.toISOString());
    } catch {}
  }

  const todayUltima = () => path.join(dirs.backupDir, `data-${dayStamp(now())}-ultima.json`);

  /**
   * Con data.json corrupto o ausente, la "ultima" de hoy puede ser lo último bueno y el
   * primer guardado la pisaría. Si existe, SIEMPRE se intenta copiar (sin mover nada) a
   * rescate-FECHA-HORA.json, un nombre que no rota. Si no se consigue, sea cual sea el
   * motivo (bloqueada, ilegible, rota), ctx.rescue queda activo: al guardar se vuelve a
   * intentar y, si no se puede, no se pisa. El aviso señala el rescate si su contenido es
   * válido; si no, la copia válida más reciente, que ningún guardado va a tocar.
   */
  async function planNotice(kind, damagedFile) {
    const ultima = todayUltima();
    const hasToday = await exists(ultima);
    let rescued = null;
    ctx.rescue = false;
    if (hasToday) {
      try {
        rescued = await setAside(ultima, dirs.backupDir, now);
      } catch {
        ctx.rescue = true;
      }
    }
    const others = (await backupCandidates(dirs)).filter((f) => f !== ultima && f !== rescued);
    const backup = rescued && (await isValidBackup(rescued)) ? rescued : await firstValidBackup(others);
    if (kind === 'missing' && !backup && !hasToday) return null; // instalación nueva: nada que avisar
    rescueExternal = true;
    pristine = true;
    return { kind, damagedFile, backup };
  }

  /** Un rescate nuevo sustituye al que señalaba el aviso si es válido y más reciente. */
  async function adoptRescue(rescue) {
    if (!notice || !rescue || !(await isValidBackup(rescue))) return;
    const current = notice.backup;
    const newer = async () => {
      if (!current || current === todayUltima() || !(await exists(current))) return true;
      const [a, b] = await Promise.all([fsp.stat(rescue), fsp.stat(current)]);
      return a.mtimeMs > b.mtimeMs;
    };
    if (await newer().catch(() => false)) {
      notice = { ...notice, backup: rescue };
      await saveMarker();
      onNotice({ ...notice, stillDamaged: false });
    }
  }

  /** La marca de rescate seguía activa de un arranque anterior: se vuelve a intentar ya. */
  async function retryPendingRescue() {
    try {
      const rescue = await setAside(todayUltima(), dirs.backupDir, now);
      ctx.rescue = false;
      await saveMarker();
      await adoptRescue(rescue);
    } catch {} // se reintenta al guardar
  }

  return {
    dirs,

    async load() {
      await loadConfig();
      const result = await enqueue(async () => {
        try {
          await loadMarker();
          const r = await readDb(dirs, notice && notice.kind === 'corrupt' ? notice.damagedFile : null);
          blocked = null;
          const damaged = Boolean(r.recoveredFrom || r.missing);
          if (damaged) {
            const kind = r.recoveredFrom ? 'corrupt' : 'missing';
            const same =
              notice && pristine && notice.kind === kind && (!notice.backup || (await exists(notice.backup)));
            if (!same) notice = await planNotice(kind, r.recoveredFrom || null);
            else if (ctx.rescue) await retryPendingRescue();
            await saveMarker();
          } else {
            if (ctx.rescue) await retryPendingRescue();
            if (notice && notice.backup && !(await exists(notice.backup))) {
              notice = null; // la copia señalada ya no está
              await saveMarker();
            }
          }
          // stillDamaged: data.json sigue sin poder leerse (la app ha arrancado vacía) o ya carga bien.
          return notice ? { ...r, notice: { ...notice, stillDamaged: damaged } } : r;
        } catch (err) {
          blocked = `No se ha podido leer data.json: ${errText(err)}`;
          throw new UserError(blocked);
        }
      });
      catchUp = catchUpExternal();
      return result;
    },

    /** Descarta el aviso de recuperación (o se ha importado algo). */
    async dismissNotice() {
      notice = null;
      pristine = false;
      await saveMarker();
    },

    /** Guarda y devuelve { warnings }. Ni la copia externa ni la de capturas se esperan. */
    save(db) {
      return enqueue(async () => {
        if (blocked) throw new UserError(`No se guarda para no pisar datos que no se han podido leer. ${blocked}`);
        if (!looksLikeDb(db)) throw new UserError('Los datos a guardar no son válidos.');
        const { text, warnings, savedAt, rescued, rescuePath } = await saveLocal(dirs, db, now, ctx);
        if (rescued || pristine) {
          if (rescued) ctx.rescue = false;
          pristine = false;
          await saveMarker();
        }
        if (rescuePath) await adoptRescue(rescuePath);
        queueLocalMedia();
        queueExternal(text, savedAt);
        return { warnings };
      });
    },

    /**
     * Al cerrar: espera a la cola de guardado y, un momento como máximo, a la copia externa
     * (`external: false` para no volver a esperarla).
     */
    async idle({ external = true } = {}) {
      await chain.catch(() => {});
      if (external) await softWait(extChain, externalIdleMs);
    },

    /** Espera a todo (para las pruebas). */
    async settle() {
      await chain.catch(() => {});
      await catchUp;
      await extChain;
      await mediaChain;
      await configChain;
    },

    async getExternal() {
      await loadConfig();
      return externalStatus();
    },

    async setExternal(folder) {
      await reloadConfig();
      checkExternalFolder(dirs.userDir, folder);
      const info = await fsp.stat(folder).catch(() => null);
      if (!info || !info.isDirectory()) throw new UserError('La carpeta elegida no existe.');
      config.externalFolder = folder;
      extLastOk = null;
      extError = null;
      extSeen = new Map();
      await saveConfig();
      await saveExternalState().catch(() => {});
      return this.copyNow();
    },

    async clearExternal() {
      await reloadConfig();
      delete config.externalFolder;
      extLastOk = null;
      extError = null;
      await saveConfig();
      publish();
      return externalStatus();
    },

    /** Copia ahora el estado de data.json a la carpeta externa y espera el resultado. */
    async copyNow() {
      await loadConfig();
      if (configError) throw new UserError(configError);
      if (!config.externalFolder) throw new UserError('No hay ninguna carpeta elegida para la segunda copia.');
      const item = await enqueue(async () => ({
        text: await fsp.readFile(dirs.dataFile, 'utf8'),
        at: (await fsp.stat(dirs.dataFile)).mtime.toISOString(),
      })).catch(() => null);
      if (item === null) throw new UserError('Todavía no hay datos guardados que copiar.');
      let valid = false;
      try {
        valid = isStoredDb(JSON.parse(item.text));
      } catch {}
      if (!valid) throw new UserError('data.json no es válido (está dañado o incompleto), así que no se copia. Importa una copia desde Ajustes.');
      const run = extChain.then(() => runExternal(item));
      extChain = run;
      await run;
      return externalStatus();
    },

    exportTo: (parent, db) => enqueue(() => exportTo(dirs, parent, db, now)),
    async applyImport(prepared, currentDb) {
      const result = await enqueue(() => applyImport(dirs, prepared, currentDb, now));
      notice = null;
      pristine = false;
      await saveMarker();
      return result;
    },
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
  citedMedia,
  readImportFile,
  applyImport,
  exportTo,
  createManager,
};
