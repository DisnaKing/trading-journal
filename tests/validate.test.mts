import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeWarnings, closesBeforeOpening } from '../src/lib/validate.ts';

const base = {
  direction: 'long' as const,
  entryPrice: 100,
  exitPrice: null,
  stopLoss: 95,
  takeProfit: 110,
  openedAt: '2026-01-05T10:00',
  closedAt: '2026-01-05T11:00',
  stillOpen: false,
};

test('operacion coherente: sin avisos', () => {
  assert.deepEqual(tradeWarnings(base), []);
  assert.deepEqual(tradeWarnings({ ...base, direction: 'short', stopLoss: 105, takeProfit: 90 }), []);
});

test('regresion: venta con objetivo por encima de la entrada', () => {
  const w = tradeWarnings({ ...base, direction: 'short', entryPrice: 1.20664, stopLoss: 1.20919, takeProfit: 1.29949 });
  assert.equal(w.length, 1);
  assert.match(w[0], /objetivo/);
  assert.equal(w[0], 'El objetivo está por encima de la entrada, y en una venta debería estar por debajo.');
});

test('largo: stop arriba o igual, objetivo abajo o igual', () => {
  assert.match(tradeWarnings({ ...base, stopLoss: 101 })[0], /stop/);
  assert.deepEqual(tradeWarnings({ ...base, stopLoss: 100 }), []); // stop a la entrada es habitual
  assert.match(tradeWarnings({ ...base, takeProfit: 99 })[0], /objetivo/);
  assert.match(tradeWarnings({ ...base, takeProfit: 100 })[0], /igual que la entrada/);
});

test('corto: al reves', () => {
  const s = { ...base, direction: 'short' as const, stopLoss: 105, takeProfit: 90 };
  assert.match(tradeWarnings({ ...s, stopLoss: 99 })[0], /El stop está por debajo de la entrada, y en una venta debería estar por encima/);
  assert.match(tradeWarnings({ ...s, takeProfit: 101 })[0], /objetivo/);
  assert.deepEqual(tradeWarnings({ ...s, stopLoss: 100 }), []);
});

test('entrada 0 o vacia no da avisos de lado; stop/objetivo vacios tampoco', () => {
  assert.deepEqual(tradeWarnings({ ...base, entryPrice: 0 }), []);
  assert.deepEqual(tradeWarnings({ ...base, entryPrice: null }), []);
  assert.deepEqual(tradeWarnings({ ...base, stopLoss: null, takeProfit: null }), []);
  assert.deepEqual(tradeWarnings({ ...base, stopLoss: 0, takeProfit: 0 }), []);
});

test('salida ausente o 0 en cerrada no es aviso', () => {
  assert.deepEqual(tradeWarnings({ ...base, exitPrice: null }), []);
  assert.deepEqual(tradeWarnings({ ...base, exitPrice: 0 }), []);
});

test('cierre anterior a la apertura', () => {
  const bad = { ...base, closedAt: '2026-01-05T09:59' };
  assert.equal(closesBeforeOpening(bad), true);
  assert.match(tradeWarnings(bad)[0], /cierre es anterior/);
  assert.equal(closesBeforeOpening({ ...bad, stillOpen: true }), false);
  assert.equal(closesBeforeOpening({ ...base, closedAt: base.openedAt }), false);
  assert.equal(closesBeforeOpening({ ...base, closedAt: null }), false);
  assert.deepEqual(tradeWarnings({ ...bad, stillOpen: true }), []);
});
