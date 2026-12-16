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

/** Carpeta temporal con userData y una carpeta "nube" hermana. */
async function sandbox() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tj-test-'));
  const userDir = path.join(root, 'userData');
  const cloud = path.join(root, 'nube');
  await fs.mkdir(userDir);
  await fs.mkdir(cloud);
  return { root, userDir, cloud, dirs: db.makeDirs(userDir) };
}
const cleanup = (sb) => fs.rm(sb.root, { recursive: true, force: true });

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
    await fs.writeFile(path.join(src, 'copia.json'), JSON.stringify({ accounts: [{ id: 'a' }], trades: [{ id: 't' }] }));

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
    await m.save(sample(2));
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
    await fs.writeFile(src, JSON.stringify(sample(1)));
    await fs.mkdir(path.join(sb.cloud, 'media'));
    await fs.writeFile(path.join(sb.cloud, 'media', 'z.png'), 'Z');
    await assert.rejects(m.applyImport(await db.readImportFile(src), sample(1)), /no se ha importado nada/);
    assert.equal(await exists(path.join(sb.dirs.mediaDir, 'z.png')), false);
  } finally {
    await cleanup(sb);
  }
});
