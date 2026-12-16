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
