'use strict';
// Pruebas de la lógica de disco (electron/db.js). Solo usan carpetas temporales.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const db = require('../electron/db');

const read = (f) => fs.readFile(f, 'utf8');
const readJson = async (f) => JSON.parse(await read(f));
const exists = (f) => fs.access(f).then(() => true, () => false);
const sample = (n) => ({ ...db.emptyDb(), trades: Array.from({ length: n }, (_, i) => ({ id: 't' + i })) });

const managersByDir = new Map();
const createManager = db.createManager.bind(db);
db.createManager = (options) => {
  const manager = createManager(options);
  const list = managersByDir.get(options.userDir) || [];
  list.push(manager);
  managersByDir.set(options.userDir, list);
  return manager;
};

let sandboxSeq = 0;

/** Carpeta temporal unica con userData y una carpeta "nube" hermana. */
async function sandbox() {
  sandboxSeq += 1;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `tj-test-${process.pid}-${sandboxSeq}-`));
  const userDir = path.join(root, 'userData');
  const cloud = path.join(root, 'nube');
  await fs.mkdir(userDir);
  await fs.mkdir(cloud);
  return { root, userDir, cloud, dirs: db.makeDirs(userDir) };
}

async function cleanup(sb) {
  const managers = managersByDir.get(sb.userDir) || [];
  for (const manager of managers) {
    await manager.settle().catch(() => {});
  }
  managersByDir.delete(sb.userDir);
  await fs.rm(sb.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

// Fecha local fija, para que la prueba valga en cualquier zona horaria.
const at = (y, m, d, h = 12) => () => new Date(y, m - 1, d, h, 0, 0);

test('dos copias por día: el estado anterior y lo último', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 10) });
    await m.save(sample(1)); // primer guardado: no había data.json previo
    assert.equal(await exists(path.join(sb.dirs.backupDir, 'data-2026-03-10.json')), false);
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-10-ultima.json'))).trades.length, 1);

    // Segundo día: el estado de "antes" es lo que había en disco.
    const m2 = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 11) });
    await m2.save(sample(2));
    await m2.save(sample(3));
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-11.json'))).trades.length, 1);
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-11-ultima.json'))).trades.length, 3);
    assert.equal((await readJson(sb.dirs.dataFile)).trades.length, 3);
  } finally {
    await cleanup(sb);
  }
});

test('un borrado por error se deshace con la copia del día', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(sb.dirs.dataFile, JSON.stringify(sample(5)));
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 5, 2) });
    await m.save(sample(0));
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-05-02.json'))).trades.length, 5);
  } finally {
    await cleanup(sb);
  }
});

test('la fecha de la copia es la local', async () => {
  const sb = await sandbox();
  try {
    // 23:59 local: en UTC puede ser ya otro día, la copia debe llevar el local.
    const m = db.createManager({ userDir: sb.userDir, now: () => new Date(2026, 0, 5, 23, 59) });
    await m.save(sample(1));
    assert.ok(await exists(path.join(sb.dirs.backupDir, 'data-2026-01-05-ultima.json')));
  } finally {
    await cleanup(sb);
  }
});

test('una copia vieja data-FECHA.json cuenta como la del día', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.backupDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.backupDir, 'data-2026-03-10.json'), '{"viejo":true}');
    await fs.writeFile(sb.dirs.dataFile, JSON.stringify(sample(2)));
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 10) });
    await m.save(sample(3));
    assert.deepEqual(await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-10.json')), { viejo: true });
  } finally {
    await cleanup(sb);
  }
});

test('rotación: 15 días, sin tocar corrupto-* ni ficheros ajenos', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.backupDir, { recursive: true });
    for (let d = 1; d <= 20; d++) {
      const day = `2026-02-${String(d).padStart(2, '0')}`;
      await fs.writeFile(path.join(sb.dirs.backupDir, `data-${day}.json`), '{}');
      await fs.writeFile(path.join(sb.dirs.backupDir, `data-${day}-ultima.json`), '{}');
    }
    for (const other of ['corrupto-123.json', 'notas.txt', 'data-nada.json', 'antes-de-importar-2026-01-01-10-00-00.json']) {
      await fs.writeFile(path.join(sb.dirs.backupDir, other), 'x');
    }
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save(sample(1));
    const names = await fs.readdir(sb.dirs.backupDir);
    const days = new Set(names.map((n) => /^data-(\d{4}-\d{2}-\d{2})/.exec(n)?.[1]).filter(Boolean));
    assert.equal(days.size, 15); // hoy + los 14 días anteriores con copia (del 7 al 20 de febrero)
    assert.ok(days.has('2026-03-01') && days.has('2026-02-20') && days.has('2026-02-07') && !days.has('2026-02-06'));
    for (const other of ['corrupto-123.json', 'notas.txt', 'data-nada.json', 'antes-de-importar-2026-01-01-10-00-00.json']) {
      assert.ok(names.includes(other), other);
    }
    // Cada día conserva sus dos ficheros.
    assert.ok(names.includes('data-2026-02-20.json') && names.includes('data-2026-02-20-ultima.json'));
  } finally {
    await cleanup(sb);
  }
});

test('capturas: se copian las que faltan, sin recopiar y sin borrar', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.mediaDir, { recursive: true });
    await fs.mkdir(sb.dirs.backupMediaDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.mediaDir, 'a.png'), 'AAAA');
    await fs.writeFile(path.join(sb.dirs.mediaDir, 'b.png'), 'BBBB');
    // Ya está con el mismo tamaño: no se toca (el contenido distinto lo demuestra).
    await fs.writeFile(path.join(sb.dirs.backupMediaDir, 'a.png'), 'xxxx');
    // Solo existe en la copia (la original se borró): se conserva.
    await fs.writeFile(path.join(sb.dirs.backupMediaDir, 'vieja.png'), 'old');
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save(sample(1));
    await m.settle();
    assert.equal(await read(path.join(sb.dirs.backupMediaDir, 'a.png')), 'xxxx');
    assert.equal(await read(path.join(sb.dirs.backupMediaDir, 'b.png')), 'BBBB');
    assert.equal(await read(path.join(sb.dirs.backupMediaDir, 'vieja.png')), 'old');
    assert.equal((await fs.readdir(sb.dirs.backupMediaDir)).filter((n) => n.endsWith('.tmp')).length, 0);
  } finally {
    await cleanup(sb);
  }
});

test('guardados seguidos sin esperar: gana el último y no queda .tmp', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    const saves = [];
    for (let i = 1; i <= 25; i++) saves.push(m.save(sample(i)));
    await Promise.all(saves);
    assert.equal((await readJson(sb.dirs.dataFile)).trades.length, 25);
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-01-ultima.json'))).trades.length, 25);
    const all = [...(await fs.readdir(sb.userDir)), ...(await fs.readdir(sb.dirs.backupDir))];
    assert.deepEqual(all.filter((n) => n.endsWith('.tmp')), []);
  } finally {
    await cleanup(sb);
  }
});

test('data.json corrupto: se aparta, la base sale vacía y _recoveredFrom no se guarda', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(sb.dirs.dataFile, '{"accounts": [ roto');
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    const loaded = await m.load();
    assert.equal(loaded.db.trades.length, 0);
    assert.ok(loaded.recoveredFrom && path.basename(loaded.recoveredFrom).startsWith('corrupto-'));
    assert.equal(await read(loaded.recoveredFrom), '{"accounts": [ roto');
    await m.save({ ...loaded.db, _recoveredFrom: loaded.recoveredFrom });
    assert.equal('_recoveredFrom' in (await readJson(sb.dirs.dataFile)), false);
    // El roto no se usa como copia del día.
    assert.equal(await exists(path.join(sb.dirs.backupDir, 'data-2026-03-01.json')), false);
  } finally {
    await cleanup(sb);
  }
});

test('un fallo de lectura que no es ENOENT ni JSON inválido bloquea el guardado', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.dataFile); // leerlo da EISDIR, como un fallo de permisos
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await assert.rejects(m.load(), /No se ha podido leer data\.json/);
    await assert.rejects(m.save(sample(1)), /no se guarda/i);
    assert.ok((await fs.stat(sb.dirs.dataFile)).isDirectory());
  } finally {
    await cleanup(sb);
  }
});

test('sin data.json, la base arranca vacía y sin aviso', async () => {
  const sb = await sandbox();
  try {
    const loaded = await db.createManager({ userDir: sb.userDir }).load();
    assert.equal(loaded.recoveredFrom, undefined);
    assert.deepEqual(loaded.db.accounts, []);
  } finally {
    await cleanup(sb);
  }
});

/* ---------------------------- Carpeta externa ---------------------------- */

test('carpeta externa: rechaza userData, su interior y sus padres', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir });
    await fs.mkdir(path.join(sb.userDir, 'backups'), { recursive: true });
    for (const bad of [sb.userDir, path.join(sb.userDir, 'backups'), sb.root, path.dirname(sb.root)]) {
      await assert.rejects(m.setExternal(bad), /datos de la aplicación/, bad);
    }
    assert.equal(await exists(sb.dirs.configFile), false);
  } finally {
    await cleanup(sb);
  }
});

test('carpeta externa: usa solo su subcarpeta y no toca lo demás', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(path.join(sb.cloud, 'mis-fotos.txt'), 'no tocar');
    await fs.mkdir(sb.dirs.mediaDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.mediaDir, 'a.png'), 'AAAA');
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await fs.writeFile(sb.dirs.dataFile, JSON.stringify(sample(1)));
    await m.save(sample(2));

    const status = await m.setExternal(sb.cloud);
    assert.equal(status.error, null);
    assert.ok(status.lastOk);
    const copy = path.join(sb.cloud, db.EXTERNAL_SUBDIR);
    assert.equal((await readJson(path.join(copy, 'data-2026-03-01-ultima.json'))).trades.length, 2);
    assert.equal((await readJson(path.join(copy, 'data-2026-03-01.json'))).trades.length, 1);
    assert.equal(await read(path.join(copy, 'media', 'a.png')), 'AAAA');
    assert.deepEqual((await fs.readdir(sb.cloud)).sort(), [db.EXTERNAL_SUBDIR, 'mis-fotos.txt'].sort());
    assert.equal(await read(path.join(sb.cloud, 'mis-fotos.txt')), 'no tocar');

    // La ruta va en config.json, no en data.json.
    assert.equal((await readJson(sb.dirs.configFile)).externalFolder, sb.cloud);
    assert.equal('externalFolder' in (await readJson(sb.dirs.dataFile)), false);

    // Cada guardado actualiza también la copia externa.
    let finished;
    const done = new Promise((resolve) => (finished = resolve));
    const m2 = db.createManager({
      userDir: sb.userDir,
      now: at(2026, 3, 1),
      onExternalStatus: (s) => s.lastOk && !s.busy && finished(),
    });
    await m2.save(sample(7));
    await done;
    assert.equal((await readJson(path.join(copy, 'data-2026-03-01-ultima.json'))).trades.length, 7);

    const cleared = await m.clearExternal();
    assert.equal(cleared.folder, null);
    assert.ok(await exists(copy)); // quitar no borra nada
  } finally {
    await cleanup(sb);
  }
});

test('carpeta externa ausente: el guardado normal funciona y el fallo se avisa', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(sb.dirs.configFile, JSON.stringify({ externalFolder: path.join(sb.root, 'desaparecida') }));
    let failed;
    const gotError = new Promise((resolve) => {
      failed = (s) => s.error && resolve(s.error);
    });
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1), onExternalStatus: (s) => failed(s) });
    const result = await m.save(sample(4));
    assert.deepEqual(result.warnings, []);
    assert.equal((await readJson(sb.dirs.dataFile)).trades.length, 4);
    assert.match(await gotError, /no está disponible/);
    assert.equal(await exists(path.join(sb.root, 'desaparecida')), false); // no se inventa la carpeta
    assert.match((await m.getExternal()).error, /no está disponible/);
    assert.match((await m.copyNow()).error, /no está disponible/); // "Copiar ahora" también lo cuenta
  } finally {
    await cleanup(sb);
  }
});

/* ------------------------- Exportar e importar -------------------------- */

test('exportar crea una carpeta con data.json y media/, y se puede importar de vuelta', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.mediaDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.mediaDir, 'a.png'), 'AAAA');
    const m = db.createManager({ userDir: sb.userDir, now: () => new Date(2026, 3, 9, 8, 5, 7) });
    const out = await m.exportTo(sb.cloud, sample(3));
    assert.equal(path.basename(out), 'trading-journal-2026-04-09-08-05-07');
    assert.equal(await read(path.join(out, 'media', 'a.png')), 'AAAA');

    const prepared = await db.readImportFile(path.join(out, 'data.json'));
    assert.equal(prepared.db.trades.length, 3);
    assert.equal(prepared.mediaSrc, path.join(out, 'media'));
  } finally {
    await cleanup(sb);
  }
});

test('importar: valida, guarda el estado actual y copia las capturas que faltan', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: () => new Date(2026, 5, 1, 10, 30, 0) });
    await fs.mkdir(sb.dirs.mediaDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.mediaDir, 'igual.png'), 'LOCAL');

    // Fichero de una copia anterior: sin strategies, backtests ni journals; media al lado.
    const src = path.join(sb.cloud, 'viejo');
    await fs.mkdir(path.join(src, 'media'), { recursive: true });
    await fs.writeFile(path.join(src, 'media', 'nueva.png'), 'NUEVA');
    await fs.writeFile(path.join(src, 'media', 'igual.png'), 'OTRA!');
    await fs.writeFile(
      path.join(src, 'copia.json'),
      JSON.stringify({ accounts: [{ id: 'a' }], trades: [{ id: 't', images: ['media://local/nueva.png', 'media://local/igual.png'] }] })
    );

    const prepared = await db.readImportFile(path.join(src, 'copia.json'));
    assert.deepEqual(prepared.db.journals, []);
    assert.deepEqual(prepared.db.strategies, []);

    const applied = await m.applyImport(prepared, sample(9));
    assert.equal(path.basename(applied.safetyCopy), 'antes-de-importar-2026-06-01-10-30-00.json');
    assert.equal((await readJson(applied.safetyCopy)).trades.length, 9);
    assert.equal(await read(path.join(sb.dirs.mediaDir, 'nueva.png')), 'NUEVA');
    assert.equal(await read(path.join(sb.dirs.mediaDir, 'igual.png')), 'LOCAL'); // nunca se pisa una captura
  } finally {
    await cleanup(sb);
  }
});

test('importar un fichero de backups/ (media al lado) y el propio data.json', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.mediaDir, { recursive: true });
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save({ ...sample(2), trades: [{ id: 't', images: ['media://local/x.png'] }] });
    await m.settle();
    await fs.mkdir(sb.dirs.backupMediaDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.backupMediaDir, 'x.png'), 'XX');
    const backup = path.join(sb.dirs.backupDir, 'data-2026-03-01-ultima.json');
    const prepared = await db.readImportFile(backup);
    assert.equal(prepared.mediaSrc, sb.dirs.backupMediaDir);
    await m.applyImport(prepared, sample(2));
    assert.equal(await read(path.join(sb.dirs.mediaDir, 'x.png')), 'XX');

    // Importar data.json desde la propia carpeta de datos: su media es la de la app.
    const own = await db.readImportFile(sb.dirs.dataFile);
    const r = await m.applyImport(own, sample(2));
    assert.deepEqual(r.warnings, []);
  } finally {
    await cleanup(sb);
  }
});

test('importar: JSON inválido o ajeno da un mensaje claro y no cambia nada', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save(sample(2));
    const before = await read(sb.dirs.dataFile);
    const bad = {
      'roto.json': '{ no es json',
      'lista.json': '[1,2,3]',
      'ajeno.json': '{"nombre":"otra app"}',
      'sin-trades.json': '{"accounts":[]}',
      'mal-tipo.json': '{"accounts":[],"trades":[],"journals":"hola"}',
      'mal-elemento.json': '{"accounts":[1],"trades":[]}',
    };
    for (const [name, content] of Object.entries(bad)) {
      const file = path.join(sb.cloud, name);
      await fs.writeFile(file, content);
      await assert.rejects(db.readImportFile(file), (err) => err instanceof db.UserError && err.message.length > 10, name);
    }
    await assert.rejects(db.readImportFile(path.join(sb.cloud, 'no-existe.json')), db.UserError);
    assert.equal(await read(sb.dirs.dataFile), before);
    assert.equal((await fs.readdir(sb.dirs.backupDir)).filter((n) => n.startsWith('antes-de-importar')).length, 0);
  } finally {
    await cleanup(sb);
  }
});

test('importar: si no se puede guardar el estado actual, no se importa nada', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: () => new Date(2026, 5, 1, 10, 30, 0) });
    await fs.mkdir(sb.dirs.backupDir, { recursive: true });
    // Un directorio con el nombre de la copia obliga a que falle.
    await fs.mkdir(path.join(sb.dirs.backupDir, 'antes-de-importar-2026-06-01-10-30-00.json'));
    const src = path.join(sb.cloud, 'c.json');
    await fs.writeFile(src, JSON.stringify({ ...sample(1), trades: [{ id: 't', images: ['media://local/z.png'] }] }));
    await fs.mkdir(path.join(sb.cloud, 'media'));
    await fs.writeFile(path.join(sb.cloud, 'media', 'z.png'), 'Z');
    await assert.rejects(m.applyImport(await db.readImportFile(src), sample(1)), /no se ha importado nada/);
    assert.equal(await exists(path.join(sb.dirs.mediaDir, 'z.png')), false);
  } finally {
    await cleanup(sb);
  }
});

/* ---------------------- Revisión: pérdidas de datos ---------------------- */

const readMaybe = (f) => fs.readFile(f, 'utf8').catch(() => null);
const rescues = async (dir) => (await fs.readdir(dir)).filter((n) => n.startsWith('rescate-'));

test('tras un arranque con data.json corrupto, la copia del día no se pisa: se aparta', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(5));
    await fs.writeFile(sb.dirs.dataFile, '{ roto');

    // Se cierra y se reabre la aplicación antes de guardar nada.
    await db.createManager({ userDir: sb.userDir, now }).load();
    const m = db.createManager({ userDir: sb.userDir, now });
    assert.ok((await m.load()).recoveredFrom);
    await m.save(sample(0));

    const [name] = await rescues(sb.dirs.backupDir);
    assert.ok(name, 'debe existir un rescate-*.json');
    assert.equal((await readJson(path.join(sb.dirs.backupDir, name))).trades.length, 5);
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-01-ultima.json'))).trades.length, 0);

    // Solo se aparta una vez: el siguiente guardado no genera más rescates.
    await m.save(sample(1));
    assert.equal((await rescues(sb.dirs.backupDir)).length, 1);
    // Y el rescate no rota.
    await db.rotate(sb.dirs.backupDir, 0);
    assert.equal((await rescues(sb.dirs.backupDir)).length, 1);
  } finally {
    await cleanup(sb);
  }
});

test('data.json ausente con copias: se avisa de la más reciente y se aparta la del día', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(4));
    await fs.rm(sb.dirs.dataFile);
    const m = db.createManager({ userDir: sb.userDir, now });
    const loaded = await m.load();
    assert.equal(loaded.notice.kind, 'missing');
    assert.match(path.basename(loaded.notice.backup), /^rescate-/); // hoy hay "ultima": se aparta ya
    assert.equal((await readJson(loaded.notice.backup)).trades.length, 4);
    await m.save(sample(0));
    const [name] = await rescues(sb.dirs.backupDir);
    assert.equal((await readJson(path.join(sb.dirs.backupDir, name))).trades.length, 4);

    // Instalación nueva (sin copias): no hay aviso.
    const fresh = await sandbox();
    try {
      assert.equal((await db.createManager({ userDir: fresh.userDir }).load()).notice, undefined);
    } finally {
      await cleanup(fresh);
    }
  } finally {
    await cleanup(sb);
  }
});

test('el rescate también se hace en la copia externa, aunque se reabra la app', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    const m0 = db.createManager({ userDir: sb.userDir, now });
    await m0.save(sample(5));
    await m0.setExternal(sb.cloud);
    await m0.settle();
    const copy = path.join(sb.cloud, db.EXTERNAL_SUBDIR);
    await fs.writeFile(sb.dirs.dataFile, 'basura');

    await db.createManager({ userDir: sb.userDir, now }).load(); // arranque que se cierra sin guardar
    const m = db.createManager({ userDir: sb.userDir, now });
    await m.load();
    await m.save(sample(0));
    await m.settle();

    const [name] = await rescues(copy);
    assert.ok(name);
    assert.equal((await readJson(path.join(copy, name))).trades.length, 5);
    assert.equal((await readJson(path.join(copy, 'data-2026-03-01-ultima.json'))).trades.length, 0);
  } finally {
    await cleanup(sb);
  }
});

test('si no se puede apartar la copia del día, no se pisa y se avisa', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(5));
    await fs.writeFile(sb.dirs.dataFile, '{ roto');
    // Un directorio donde iría el temporal del rescate hace fallar la copia.
    await fs.mkdir(path.join(sb.dirs.backupDir, 'rescate-2026-03-01-12-00-00.json.tmp'));
    const m = db.createManager({ userDir: sb.userDir, now });
    await m.load();
    const { warnings } = await m.save(sample(0));
    assert.ok(warnings.some((w) => /rescate|apartar/i.test(w)));
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-01-ultima.json'))).trades.length, 5);
    assert.equal((await readJson(sb.dirs.dataFile)).trades.length, 0); // lo nuevo sí se guarda
  } finally {
    await cleanup(sb);
  }
});

test('Copiar ahora valida el contenido antes de copiar', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save(sample(3));
    await m.setExternal(sb.cloud);
    await m.settle();
    const copy = path.join(sb.cloud, db.EXTERNAL_SUBDIR, 'data-2026-03-01-ultima.json');
    const good = await read(copy);
    await fs.writeFile(sb.dirs.dataFile, '{ roto');
    await assert.rejects(m.copyNow(), /no es válido|dañado/);
    await fs.writeFile(sb.dirs.dataFile, '[1,2]');
    await assert.rejects(m.copyNow(), /no es válido|dañado/);
    await fs.writeFile(sb.dirs.dataFile, '{"accounts":"x"}');
    await assert.rejects(m.copyNow(), /no es válido|dañado/);
    // Un data.json antiguo al que le faltan listas no está dañado.
    assert.equal(await read(copy), good); // lo rechazado no ha tocado la copia
    await fs.writeFile(sb.dirs.dataFile, '{"accounts":[],"trades":[{"id":"t"}]}');
    await m.copyNow();
    assert.equal((await readJson(copy)).trades.length, 1);
    await m.settle();
  } finally {
    await cleanup(sb);
  }
});

test('idle espera a la copia externa y al arrancar se pone al día', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    const m = db.createManager({ userDir: sb.userDir, now });
    await m.save(sample(1));
    await m.setExternal(sb.cloud);
    await m.save(sample(2));
    await m.idle();
    const ultima = path.join(sb.cloud, db.EXTERNAL_SUBDIR, 'data-2026-03-01-ultima.json');
    assert.equal((await readJson(ultima)).trades.length, 2);

    // La copia externa se quedó atrasada (p. ej. nube desconectada al cerrar).
    await fs.writeFile(sb.dirs.dataFile, JSON.stringify(sample(9)));
    const m2 = db.createManager({ userDir: sb.userDir, now });
    await m2.load();
    await m2.settle();
    assert.equal((await readJson(ultima)).trades.length, 9);
  } finally {
    await cleanup(sb);
  }
});

test('config.json ilegible: se avisa, no se sobrescribe y no se apaga en silencio', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(sb.dirs.configFile, '{ no es json');
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    const status = await m.getExternal();
    assert.match(status.configError, /config\.json/);
    await assert.rejects(m.setExternal(sb.cloud), /config\.json/);
    await assert.rejects(m.clearExternal(), /config\.json/);
    await m.save(sample(1)); // el guardado normal no se resiente
    assert.equal(await read(sb.dirs.configFile), '{ no es json');

    // Sin config.json (ENOENT) todo es normal.
    await fs.rm(sb.dirs.configFile);
    const ok = await db.createManager({ userDir: sb.userDir }).getExternal();
    assert.equal(ok.configError, null);
  } finally {
    await cleanup(sb);
  }
});

test('copiar a la carpeta externa no reescribe config.json', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save(sample(1));
    await m.setExternal(sb.cloud);
    const before = await read(sb.dirs.configFile);
    await new Promise((r) => setTimeout(r, 30));
    const mtime = (await fs.stat(sb.dirs.configFile)).mtimeMs;
    await m.save(sample(2));
    await m.copyNow();
    await m.settle();
    assert.equal(await read(sb.dirs.configFile), before);
    assert.equal((await fs.stat(sb.dirs.configFile)).mtimeMs, mtime);
    assert.ok((await m.getExternal()).lastOk);
  } finally {
    await cleanup(sb);
  }
});

test('la copia local de capturas no retiene el guardado y avisa si falla', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.mediaDir, { recursive: true });
    await fs.writeFile(path.join(sb.dirs.mediaDir, 'a.png'), 'AAAA');
    await fs.mkdir(sb.dirs.backupDir, { recursive: true });
    await fs.writeFile(sb.dirs.backupMediaDir, 'soy un fichero, no una carpeta');
    const warnings = [];
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1), onWarning: (w) => warnings.push(w) });
    const result = await m.save(sample(1));
    assert.deepEqual(result.warnings, []); // la respuesta no espera a las capturas
    await m.settle();
    assert.ok(warnings.at(-1) && /capturas/i.test(warnings.at(-1)));
    // Cuando se arregla, el aviso se quita.
    await fs.rm(sb.dirs.backupMediaDir);
    await m.save(sample(2));
    await m.settle();
    assert.equal(warnings.at(-1), null);
    assert.equal(await read(path.join(sb.dirs.backupMediaDir, 'a.png')), 'AAAA');
  } finally {
    await cleanup(sb);
  }
});

test('si falla la copia previa del día, se reintenta en el siguiente guardado', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(sb.dirs.dataFile, JSON.stringify(sample(5)));
    await fs.mkdir(sb.dirs.backupDir, { recursive: true });
    const block = path.join(sb.dirs.backupDir, 'data-2026-03-01.json.tmp');
    await fs.mkdir(block);
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    const first = await m.save(sample(1));
    assert.ok(first.warnings.length);
    await fs.rm(block, { recursive: true });
    await m.save(sample(2));
    assert.equal((await readJson(path.join(sb.dirs.backupDir, 'data-2026-03-01.json'))).trades.length, 5);
  } finally {
    await cleanup(sb);
  }
});

test('escritura atómica: reintenta el rename ante EPERM/EBUSY y falla si persiste', async () => {
  const sb = await sandbox();
  const realRename = fs.rename;
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    let fails = 2;
    fs.rename = async (...args) => {
      if (fails-- > 0) throw Object.assign(new Error('bloqueado'), { code: 'EBUSY' });
      return realRename(...args);
    };
    await m.save(sample(1));
    assert.equal((await readJson(sb.dirs.dataFile)).trades.length, 1);
    fs.rename = async () => {
      throw Object.assign(new Error('denegado'), { code: 'EPERM' });
    };
    await assert.rejects(m.save(sample(2)), /denegado/);
  } finally {
    fs.rename = realRename;
    await cleanup(sb);
  }
});

test('importar: rellena lo que la interfaz da por hecho y rechaza elementos sin id', async () => {
  const sb = await sandbox();
  try {
    const file = path.join(sb.cloud, 'incompleto.json');
    await fs.writeFile(
      file,
      JSON.stringify({
        accounts: [{ id: 'a' }],
        trades: [{ id: 't', images: 'x' }],
        journals: [{ id: 'j', blocks: [{ id: 'b', type: 'checklist' }] }],
        strategies: [{ id: 's', risk: { maxTradesPerDay: 3 } }],
        settings: 'raro',
      })
    );
    const { db: out } = await db.readImportFile(file);
    assert.deepEqual([out.trades[0].images, out.trades[0].tags, out.trades[0].stepsFollowed], [[], [], []]);
    assert.deepEqual([out.journals[0].tags, out.journals[0].blocks[0].items], [[], []]);
    assert.deepEqual([out.strategies[0].steps, out.strategies[0].risk.maxTradesPerDay, out.strategies[0].risk.minRiskReward], [[], 3, null]);
    assert.equal(out.settings.locale, 'es-ES');
    for (const bad of [{ accounts: [{ name: 'sin id' }], trades: [] }, { accounts: [], trades: [{ id: 't' }, 5] }]) {
      await fs.writeFile(file, JSON.stringify(bad));
      await assert.rejects(db.readImportFile(file), /identificador/);
    }
  } finally {
    await cleanup(sb);
  }
});

test('importar: solo se copian las capturas que cita el JSON', async () => {
  const sb = await sandbox();
  try {
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    const src = path.join(sb.cloud, 'c');
    await fs.mkdir(path.join(src, 'media'), { recursive: true });
    for (const n of ['citada.png', 'ajena.png', 'en-diario.png']) await fs.writeFile(path.join(src, 'media', n), n);
    await fs.writeFile(
      path.join(src, 'd.json'),
      JSON.stringify({
        accounts: [],
        trades: [{ id: 't', images: ['media://local/citada.png', 'media://local/..%2F..%2Fescapa.png'] }],
        journals: [{ id: 'j', blocks: [{ id: 'b', type: 'image', src: 'media://local/en-diario.png' }] }],
      })
    );
    await fs.writeFile(path.join(src, 'escapa.png'), 'fuera');
    const prepared = await db.readImportFile(path.join(src, 'd.json'));
    await m.applyImport(prepared, sample(0));
    assert.deepEqual((await fs.readdir(sb.dirs.mediaDir)).sort(), ['citada.png', 'en-diario.png']);
  } finally {
    await cleanup(sb);
  }
});

/* --------------------- Aviso de recuperación estable --------------------- */

test('el aviso señala un rescate estable, también tras reabrir varias veces y tras guardar', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(5));
    await fs.writeFile(sb.dirs.dataFile, '{ roto');

    const first = (await db.createManager({ userDir: sb.userDir, now }).load()).notice;
    const second = (await db.createManager({ userDir: sb.userDir, now }).load()).notice;
    const m = db.createManager({ userDir: sb.userDir, now });
    const third = (await m.load()).notice;
    assert.equal(first.kind, 'corrupt');
    assert.match(path.basename(first.backup), /^rescate-/);
    assert.equal((await readJson(first.backup)).trades.length, 5);
    assert.deepEqual([second.backup, third.backup], [first.backup, first.backup]);
    assert.equal((await rescues(sb.dirs.backupDir)).length, 1); // reabrir no crea rescates repetidos
    assert.equal((await fs.readdir(sb.dirs.backupDir)).filter((n) => n.startsWith('corrupto-')).length, 1);

    await m.save(sample(0));
    // La copia de hoy ya está casi vacía, pero el aviso sigue apuntando a lo bueno.
    const after = (await db.createManager({ userDir: sb.userDir, now }).load()).notice;
    assert.equal(after.backup, first.backup);
    assert.equal((await readJson(after.backup)).trades.length, 5);
    assert.equal((await rescues(sb.dirs.backupDir)).length, 1);

    // Descartado, desaparece.
    await m.dismissNotice();
    assert.equal((await db.createManager({ userDir: sb.userDir, now }).load()).notice, undefined);
  } finally {
    await cleanup(sb);
  }
});

test('sin copia de hoy, el aviso señala la copia válida más reciente (salta las rotas)', async () => {
  const sb = await sandbox();
  try {
    await fs.mkdir(sb.dirs.backupDir, { recursive: true });
    const put = (name, content) => fs.writeFile(path.join(sb.dirs.backupDir, name), content);
    await put('data-2026-02-27-ultima.json', JSON.stringify(sample(2)));
    await put('data-2026-02-28-ultima.json', JSON.stringify(sample(3)));
    await put('data-2026-02-28.json', JSON.stringify(sample(1)));
    await put('data-2026-03-01.json', '{ rota'); // la más reciente está rota
    await fs.writeFile(sb.dirs.dataFile, 'basura');
    const loaded = await db.createManager({ userDir: sb.userDir, now: at(2026, 3, 2) }).load();
    assert.equal(path.basename(loaded.notice.backup), 'data-2026-02-28-ultima.json');
    assert.equal((await rescues(sb.dirs.backupDir)).length, 0); // nada que apartar: hoy no hay "ultima"

    await fs.rm(sb.dirs.dataFile);
    const missing = await db.createManager({ userDir: sb.userDir, now: at(2026, 3, 2) }).load();
    assert.equal(missing.notice.kind, 'missing');
    assert.equal(path.basename(missing.notice.backup), 'data-2026-02-28-ultima.json');
  } finally {
    await cleanup(sb);
  }
});

test('importar quita el aviso', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(2));
    await fs.rm(sb.dirs.dataFile);
    const m = db.createManager({ userDir: sb.userDir, now });
    assert.ok((await m.load()).notice);
    const file = path.join(sb.cloud, 'c.json');
    await fs.writeFile(file, JSON.stringify(sample(1)));
    await m.applyImport(await db.readImportFile(file), sample(0));
    await m.save(sample(1)); // la interfaz guarda lo importado
    assert.equal((await db.createManager({ userDir: sb.userDir, now }).load()).notice, undefined);
  } finally {
    await cleanup(sb);
  }
});

/* ------------------------------ Detalles ------------------------------- */

test('config.json arreglado: setExternal y clearExternal lo releen', async () => {
  const sb = await sandbox();
  try {
    await fs.writeFile(sb.dirs.configFile, '{ roto');
    const m = db.createManager({ userDir: sb.userDir, now: at(2026, 3, 1) });
    await m.save(sample(1));
    assert.ok((await m.getExternal()).configError);
    await fs.writeFile(sb.dirs.configFile, '{}'); // el usuario lo arregla
    const status = await m.setExternal(sb.cloud);
    assert.equal(status.configError, null);
    assert.equal(status.folder, sb.cloud);
    await fs.writeFile(sb.dirs.configFile, '{ otra vez roto');
    await assert.rejects(m.clearExternal(), /config\.json/);
    await fs.writeFile(sb.dirs.configFile, JSON.stringify({ externalFolder: sb.cloud }));
    assert.equal((await m.clearExternal()).folder, null);
  } finally {
    await cleanup(sb);
  }
});

test('una captura de solo lectura se copia (y no quedan .tmp)', async () => {
  const sb = await sandbox();
  const file = path.join(sb.root, 'origen', 'a.png');
  try {
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, 'AAAA');
    await fs.chmod(file, 0o444);
    const r = await db.syncMedia(path.dirname(file), path.join(sb.root, 'destino'));
    assert.deepEqual(r.errors, []);
    assert.equal(await read(path.join(sb.root, 'destino', 'a.png')), 'AAAA');
    assert.deepEqual((await fs.readdir(path.join(sb.root, 'destino'))).filter((n) => n.endsWith('.tmp')), []);
  } finally {
    await fs.chmod(file, 0o666).catch(() => {});
    await cleanup(sb);
  }
});

test('"última copia correcta" es la fecha del contenido copiado', async () => {
  const sb = await sandbox();
  try {
    let clock = new Date(2026, 2, 1, 12, 0, 0);
    const m = db.createManager({ userDir: sb.userDir, now: () => clock });
    await m.save(sample(1));
    await m.setExternal(sb.cloud);
    await m.settle();
    await m.save(sample(2)); // contenido de las 12:00...
    clock = new Date(2026, 2, 1, 18, 0, 0); // ...y la copia termina "más tarde"
    await m.settle();
    assert.equal((await m.getExternal()).lastOk, new Date(2026, 2, 1, 12, 0, 0).toISOString());
  } finally {
    await cleanup(sb);
  }
});

test('una pasada externa abandonada por tiempo no escribe encima de una más nueva', async () => {
  const sb = await sandbox();
  const realOpen = fs.open;
  try {
    const statuses = [];
    const m = db.createManager({
      userDir: sb.userDir,
      now: at(2026, 3, 1),
      externalTimeoutMs: 40,
      onExternalStatus: (s) => statuses.push(s),
    });
    await m.save(sample(1));
    await m.setExternal(sb.cloud);
    await m.settle();
    let slow = true;
    fs.open = async (p, ...rest) => {
      if (slow && String(p).includes('nube') && String(p).includes('ultima')) {
        slow = false;
        await new Promise((r) => setTimeout(r, 250)); // esta pasada se queda colgada
      }
      return realOpen(p, ...rest);
    };
    await m.save(sample(2)); // pasada 1: se da por perdida
    await new Promise((r) => setTimeout(r, 80));
    await m.save(sample(3)); // pasada 2
    await m.settle();
    await new Promise((r) => setTimeout(r, 350)); // la pasada 1 despierta
    const ultima = path.join(sb.cloud, db.EXTERNAL_SUBDIR, 'data-2026-03-01-ultima.json');
    assert.equal((await readJson(ultima)).trades.length, 3);
    assert.ok(statuses.some((s) => /tarda demasiado/.test(s.error || '')));
    assert.deepEqual((await fs.readdir(path.join(sb.cloud, db.EXTERNAL_SUBDIR))).filter((n) => n.endsWith('.tmp')), []);
  } finally {
    fs.open = realOpen;
    await cleanup(sb);
  }
});

/* ------- La "ultima" de hoy bloqueada (EBUSY) al cargar con data.json dañado ------- */

/** Simula una "ultima" bloqueada por otro programa: lecturas y copias fallan con EBUSY. */
function lockUltima({ failures = Infinity } = {}) {
  const real = { readFile: fs.readFile, copyFile: fs.copyFile };
  let left = failures;
  const busy = () => Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
  const hit = (p) => String(p).endsWith('-ultima.json') && left-- > 0;
  fs.readFile = async (p, ...rest) => {
    if (hit(p)) throw busy();
    return real.readFile(p, ...rest);
  };
  fs.copyFile = async (src, ...rest) => {
    if (hit(src)) throw busy();
    return real.copyFile(src, ...rest);
  };
  return () => Object.assign(fs, real);
}
const tradesIn = async (f) => (await readJson(f)).trades.length;
const damage = {
  corrupta: (sb) => fs.writeFile(sb.dirs.dataFile, '{ roto'),
  ausente: (sb) => fs.rm(sb.dirs.dataFile),
};

for (const [kind, hurt] of Object.entries(damage)) {
  test(`"ultima" bloqueada de forma permanente al cargar con data.json ${kind}: no se pierde el trabajo del día`, async () => {
    const sb = await sandbox();
    let unlock = () => {};
    try {
      const now = at(2026, 3, 1);
      const m0 = db.createManager({ userDir: sb.userDir, now });
      await m0.save(sample(5));
      await m0.setExternal(sb.cloud);
      await m0.settle();
      await fs.mkdir(sb.dirs.backupDir, { recursive: true });
      await fs.writeFile(path.join(sb.dirs.backupDir, 'data-2026-02-28-ultima.json'), JSON.stringify(sample(2)));
      await hurt(sb);

      const notices = [];
      unlock = lockUltima();
      const m = db.createManager({ userDir: sb.userDir, now, onNotice: (n) => notices.push(n) });
      const loaded = await m.load();
      assert.ok(loaded.notice, 'debe haber aviso');
      const { warnings } = await m.save(sample(0)); // sigue bloqueada: no se pisa y se avisa
      assert.ok(warnings.some((w) => /apartar|rescate/i.test(w)));
      unlock();
      await m.settle(); // la pasada externa también termina antes de "cerrar"
      const ultima = path.join(sb.dirs.backupDir, 'data-2026-03-01-ultima.json');
      assert.equal(await tradesIn(ultima), 5);

      // Se cierra y se reabre con la copia ya accesible: se aparta y el aviso la señala.
      const m2 = db.createManager({ userDir: sb.userDir, now, onNotice: (n) => notices.push(n) });
      const reopened = await m2.load();
      assert.match(path.basename(reopened.notice.backup), /^rescate-/);
      assert.equal(await tradesIn(reopened.notice.backup), 5);
      await m2.save(sample(1));
      await m2.settle();
      assert.equal(await tradesIn(ultima), 1);
      assert.equal(await tradesIn(reopened.notice.backup), 5); // las operaciones siguen en algún fichero
      const copy = path.join(sb.cloud, db.EXTERNAL_SUBDIR);
      const [ext] = await rescues(copy);
      assert.ok(ext, 'también en la copia externa');
      assert.equal(await tradesIn(path.join(copy, ext)), 5);
    } finally {
      unlock();
      await cleanup(sb);
    }
  });

  test(`"ultima" bloqueada solo un momento al cargar con data.json ${kind}: se aparta tras reintentar`, async () => {
    const sb = await sandbox();
    let unlock = () => {};
    try {
      const now = at(2026, 3, 1);
      await db.createManager({ userDir: sb.userDir, now }).save(sample(5));
      await hurt(sb);
      unlock = lockUltima({ failures: 2 });
      const m = db.createManager({ userDir: sb.userDir, now });
      const { notice } = await m.load();
      unlock();
      assert.match(path.basename(notice.backup), /^rescate-/);
      assert.equal(await tradesIn(notice.backup), 5);
      const { warnings } = await m.save(sample(0));
      assert.deepEqual(warnings, []);
      assert.equal(await tradesIn(notice.backup), 5);
    } finally {
      unlock();
      await cleanup(sb);
    }
  });
}

test('si el rescate se hace al guardar, el aviso pasa a señalarlo sin recargar', async () => {
  const sb = await sandbox();
  let unlock = () => {};
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(5));
    await fs.writeFile(path.join(sb.dirs.backupDir, 'data-2026-02-28-ultima.json'), JSON.stringify(sample(2)));
    await fs.writeFile(sb.dirs.dataFile, '{ roto');
    const notices = [];
    unlock = lockUltima();
    const m = db.createManager({ userDir: sb.userDir, now, onNotice: (n) => notices.push(n) });
    const first = (await m.load()).notice;
    unlock(); // el bloqueo se levanta antes de guardar
    await m.save(sample(0));
    const last = notices.at(-1);
    assert.ok(last, 'la interfaz debe recibir el aviso nuevo');
    assert.match(path.basename(last.backup), /^rescate-/);
    assert.equal(await tradesIn(last.backup), 5);
    assert.notEqual(last.backup, first.backup);
    assert.equal(last.stillDamaged, false);
    // Persistente: al reabrir sigue señalando lo mejor.
    assert.equal((await db.createManager({ userDir: sb.userDir, now }).load()).notice.backup, last.backup);
  } finally {
    unlock();
    await cleanup(sb);
  }
});

test('si data.json carga bien al reabrir (repuesto a mano), el aviso no dice que está dañado ahora', async () => {
  const sb = await sandbox();
  try {
    const now = at(2026, 3, 1);
    await db.createManager({ userDir: sb.userDir, now }).save(sample(5));
    await fs.writeFile(sb.dirs.dataFile, '{ roto');
    assert.equal((await db.createManager({ userDir: sb.userDir, now }).load()).notice.stillDamaged, true);
    await fs.writeFile(sb.dirs.dataFile, JSON.stringify(sample(3)));
    const again = await db.createManager({ userDir: sb.userDir, now }).load();
    assert.equal(again.notice.stillDamaged, false);
    assert.equal(await tradesIn(again.notice.backup), 5); // la protección sigue ahí
  } finally {
    await cleanup(sb);
  }
});
