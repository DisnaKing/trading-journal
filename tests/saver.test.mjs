// Pruebas de la cola de guardado de la interfaz (src/lib/saver.ts), con temporizadores simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaver } from '../src/lib/saver.ts';

function harness(save, options = {}) {
  const timers = [];
  const states = [];
  const saver = createSaver({
    save,
    onChange: (s) => states.push(s),
    setTimer: (fn, ms) => {
      const t = { fn, ms, active: true };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      t.active = false;
    },
    now: () => 1000,
    ...options,
  });
  // Dispara el último temporizador activo.
  const fire = async () => {
    const t = [...timers].reverse().find((x) => x.active);
    assert.ok(t, 'no hay temporizador activo');
    t.active = false;
    t.fn();
    await Promise.resolve();
  };
  return { saver, timers, states, fire };
}

const tick = () => new Promise((r) => setImmediate(r));

test('guarda tras la espera y solo el último estado', async () => {
  const saved = [];
  const h = harness(async (v) => (saved.push(v), { ok: true }));
  h.saver.schedule(1);
  h.saver.schedule(2);
  assert.equal(h.timers.filter((t) => t.active).length, 1);
  assert.equal(h.timers.at(-1).ms, 400);
  await h.fire();
  await tick();
  assert.deepEqual(saved, [2]);
  assert.equal(h.states.at(-1).error, null);
  assert.equal(h.saver.hasPending(), false);
});

test('si falla conserva el estado, avisa y reintenta solo hasta que va bien', async () => {
  let fail = true;
  const saved = [];
  const h = harness(async (v) => (fail ? { ok: false, error: 'disco lleno' } : (saved.push(v), { ok: true })));
  h.saver.schedule('A');
  await h.fire();
  await tick();
  assert.equal(h.states.at(-1).error, 'disco lleno');
  assert.equal(h.timers.at(-1).ms, 5000);
  assert.equal(h.saver.hasPending(), true);
  await h.fire(); // segundo intento, sigue fallando
  await tick();
  assert.equal(h.states.at(-1).error, 'disco lleno');
  fail = false;
  await h.fire();
  await tick();
  assert.deepEqual(saved, ['A']);
  assert.equal(h.states.at(-1).error, null);
  assert.equal(h.saver.hasPending(), false);
});

test('un guardado viejo fallido nunca pisa a uno más nuevo', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const saved = [];
  let calls = 0;
  const h = harness(async (v) => {
    calls++;
    if (calls === 1) {
      await gate;
      return { ok: false, error: 'fallo' };
    }
    saved.push(v);
    return { ok: true };
  });
  h.saver.schedule('viejo');
  await h.fire();
  await tick();
  h.saver.schedule('nuevo'); // llega mientras el viejo está en curso
  release();
  await tick();
  await h.fire(); // el reintento guarda lo nuevo
  await tick();
  assert.deepEqual(saved, ['nuevo']);
});

test('nunca hay dos guardados a la vez', async () => {
  let running = 0;
  let max = 0;
  const saved = [];
  const h = harness(async (v) => {
    running++;
    max = Math.max(max, running);
    await tick();
    saved.push(v);
    running--;
    return { ok: true };
  });
  h.saver.schedule(1);
  const first = h.saver.flush();
  h.saver.schedule(2);
  const second = h.saver.flush();
  assert.equal(await first && await second, true);
  assert.equal(max, 1);
  assert.deepEqual(saved, [1, 2]);
});

test('flush devuelve false si no se pudo guardar y true si no hay nada pendiente', async () => {
  const h = harness(async () => ({ ok: false, error: 'x' }));
  assert.equal(await h.saver.flush(), true);
  h.saver.schedule(1);
  assert.equal(await h.saver.flush(), false);
});

test('una excepción del guardado cuenta como fallo', async () => {
  const h = harness(async () => {
    throw new Error('IPC roto');
  });
  h.saver.schedule(1);
  assert.equal(await h.saver.flush(), false);
  assert.equal(h.states.at(-1).error, 'IPC roto');
});

test('sendNow envía lo pendiente aunque haya un guardado en curso, y el viejo fallido no vuelve', async () => {
  const sent = [];
  let releaseOld;
  const h = harness(async (v) => {
    sent.push(v);
    if (v === 'viejo') {
      await new Promise((r) => (releaseOld = r));
      return { ok: false, error: 'fallo' };
    }
    return { ok: true };
  });
  h.saver.schedule('viejo');
  await h.fire(); // el viejo queda en curso
  h.saver.schedule('nuevo');
  h.saver.sendNow(); // recarga: sale en el acto, sin esperar al viejo
  assert.deepEqual(sent, ['viejo', 'nuevo']);
  releaseOld();
  await tick();
  assert.equal(h.saver.hasPending(), false); // el viejo fallido no se reencola
  assert.equal(h.states.at(-1).error, null);
  assert.equal(h.timers.filter((t) => t.active).length, 0);
});

test('flush espera también a lo enviado con sendNow', async () => {
  let release;
  const h = harness(() => new Promise((r) => (release = () => r({ ok: true }))));
  h.saver.schedule(1);
  h.saver.sendNow();
  let done = false;
  const flushed = h.saver.flush().then((ok) => ((done = true), ok));
  await tick();
  assert.equal(done, false);
  release();
  assert.equal(await flushed, true);
});

/* ---- Regla: si hay algo sin guardar, hay un envío en curso o un temporizador armado ---- */

/** Arnés con guardados que se resuelven a mano, para controlar el orden. */
function manual() {
  const timers = [];
  const calls = [];
  const states = [];
  const saver = createSaver({
    save: (value) => new Promise((resolve) => calls.push({ value, resolve, done: false })),
    onChange: (s) => states.push(s),
    setTimer: (fn, ms) => {
      const t = { fn, ms, active: true };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      t.active = false;
    },
    now: () => 1,
  });
  const active = () => timers.filter((t) => t.active);
  const fire = () => {
    const t = active().at(-1);
    assert.ok(t, 'no hay temporizador armado');
    t.active = false;
    t.fn();
  };
  const open = () => calls.filter((c) => !c.done);
  const finish = (call, ok) => {
    call.done = true;
    call.resolve(ok ? { ok: true } : { ok: false, error: 'fallo' });
  };
  return { saver, timers, calls, states, active, fire, open, finish };
}

test('v1 falla mientras v2 espera con su temporizador ya disparado: v2 no se queda colgado', async () => {
  const h = manual();
  h.saver.schedule('v1');
  h.fire();
  h.saver.schedule('v2');
  h.fire(); // el temporizador de v2 salta mientras v1 sigue en curso
  assert.equal(h.open().length, 1);
  h.finish(h.open()[0], false);
  await tick();
  assert.equal(h.states.at(-1).error, 'fallo'); // se avisa
  assert.ok(h.open().length > 0 || h.active().length > 0, 'v2 sin envío ni temporizador');
  // Reintento: acaba guardándose v2 y el aviso se quita.
  while (h.open().length || h.active().length) {
    if (h.open().length) h.finish(h.open()[0], true);
    else h.fire();
    await tick();
  }
  assert.equal(h.calls.at(-1).value, 'v2');
  assert.equal(h.states.at(-1).error, null);
  assert.equal(h.saver.hasPending(), false);
});

test('lo mismo con flush() coincidiendo', async () => {
  const h = manual();
  h.saver.schedule('v1');
  h.fire();
  h.saver.schedule('v2');
  h.fire();
  const flushed = h.saver.flush();
  h.finish(h.open()[0], false);
  await tick();
  assert.equal(await flushed, false);
  assert.equal(h.states.at(-1).error, 'fallo');
  assert.ok(h.open().length > 0 || h.active().length > 0);
});

test('lo mismo con sendNow(): lo viejo fallido no vuelve y lo nuevo no se queda sin reintento', async () => {
  const h = manual();
  h.saver.schedule('v1');
  h.fire();
  h.saver.schedule('v2');
  h.saver.sendNow();
  assert.deepEqual(h.open().map((c) => c.value), ['v1', 'v2']);
  h.finish(h.open()[0], false); // v1 (viejo) falla
  await tick();
  h.finish(h.open()[0], false); // v2 también
  await tick();
  assert.equal(h.states.at(-1).error, 'fallo');
  assert.ok(h.open().length > 0 || h.active().length > 0, 'v2 sin reintento');
  h.fire();
  await tick();
  assert.equal(h.open().at(-1).value, 'v2'); // se reintenta v2, nunca v1
});

test('varios envíos en vuelo que acaban en distinto orden', async () => {
  const h = manual();
  h.saver.schedule('v1');
  h.saver.sendNow();
  h.saver.schedule('v2');
  h.saver.sendNow();
  const [c1, c2] = h.open();
  h.finish(c2, false); // el nuevo falla primero
  await tick();
  assert.equal(h.states.at(-1).error, 'fallo');
  h.finish(c1, true); // el viejo acaba bien después: el aviso no se quita
  await tick();
  assert.equal(h.states.at(-1).error, 'fallo');
  assert.ok(h.open().length > 0 || h.active().length > 0);
  while (h.open().length || h.active().length) {
    if (h.open().length) h.finish(h.open()[0], true);
    else h.fire();
    await tick();
  }
  assert.equal(h.states.at(-1).error, null);
  assert.equal(h.calls.at(-1).value, 'v2');
});

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('secuencias aleatorias (semilla fija): la regla se cumple siempre y al final se guarda lo último', async () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rnd = prng(seed);
    const h = manual();
    let version = 0;
    let disk = 0;
    let lastFailed = false;
    const flushes = [];
    const check = (where) => {
      const unsaved = disk < version;
      if (!unsaved) return;
      assert.ok(h.open().length > 0 || h.active().length > 0, `semilla ${seed}: sin envío ni temporizador (${where})`);
      if (h.open().length === 0 && lastFailed) {
        assert.ok(h.states.at(-1)?.error, `semilla ${seed}: fallo sin aviso (${where})`);
      }
    };
    for (let step = 0; step < 40; step++) {
      const r = rnd();
      let op = 'nada';
      if (r < 0.3) {
        h.saver.schedule(++version);
        op = 'cambio';
      } else if (r < 0.45 && h.active().length) {
        h.fire();
        op = 'temporizador';
      } else if (r < 0.8 && h.open().length) {
        const call = h.open()[Math.floor(rnd() * h.open().length)];
        const ok = rnd() > 0.4;
        if (ok) disk = Math.max(disk, call.value);
        // Solo cuenta el resultado del envío más reciente; el de uno ya superado se ignora.
        if (call === h.calls.at(-1)) lastFailed = !ok;
        h.finish(call, ok);
        op = ok ? 'ok' : 'fallo';
      } else if (r < 0.9) {
        flushes.push(h.saver.flush());
        op = 'flush';
      } else {
        h.saver.sendNow();
        op = 'sendNow';
      }
      await tick();
      check(op);
    }
    // Se deja que todo termine bien: al final está guardado lo último y sin aviso.
    for (let i = 0; i < 200 && (h.open().length || h.active().length); i++) {
      if (h.open().length) {
        const call = h.open()[0];
        disk = Math.max(disk, call.value);
        h.finish(call, true);
      } else {
        h.fire();
      }
      await tick();
    }
    await Promise.all(flushes);
    assert.equal(disk, version, `semilla ${seed}: no se guardó lo último`);
    assert.equal(h.saver.hasPending(), false);
    assert.equal(h.states.at(-1)?.error ?? null, null);
  }
});
