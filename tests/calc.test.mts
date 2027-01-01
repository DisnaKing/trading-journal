import test from 'node:test';
import assert from 'node:assert/strict';
import { computePnl, computeRisk, rMultiple } from '../src/lib/calc.ts';
import { defaultInstruments, effectiveMultiplier, findInstrument, canonicalSymbol } from '../src/lib/instruments.ts';
import type { Trade } from '../src/types.ts';

const catalog = defaultInstruments((p) => `${p}_test`);

test('NQ: 10 puntos con 1 contrato son 200 $', () => {
  const nq = findInstrument(catalog, 'NQ1!');
  assert.ok(nq);
  const mult = effectiveMultiplier(nq, 18010);
  assert.equal(mult, 20);
  assert.equal(computePnl('long', 18000, 18010, 1, 0, mult), 200);
  assert.equal(computePnl('short', 18000, 17990, 1, 4.5, mult), 200 - 4.5);
});

test('MNQ, ES y MES usan su valor por punto', () => {
  assert.equal(computePnl('long', 18000, 18010, 2, 0, effectiveMultiplier(findInstrument(catalog, 'MNQ'), 18010)), 40);
  assert.equal(computePnl('long', 5000, 5010, 1, 0, effectiveMultiplier(findInstrument(catalog, 'ES'), 5010)), 500);
  assert.equal(computePnl('short', 5000, 5002, 3, 0, effectiveMultiplier(findInstrument(catalog, 'MES'), 5002)), -30);
});

test('EURUSD: 10 pips con 1 lote son 100 $', () => {
  const eurusd = findInstrument(catalog, 'EUR/USD');
  assert.ok(eurusd);
  const mult = effectiveMultiplier(eurusd, 1.101);
  assert.equal(mult, 100_000);
  assert.equal(Number(computePnl('long', 1.1, 1.101, 1, 0, mult).toFixed(2)), 100);
  assert.equal(Number(computeRisk(1.1, 1.099, 1, effectiveMultiplier(eurusd, 1.1)).toFixed(2)), 100);
});

test('USDJPY divide el nocional por el precio', () => {
  const usdjpy = findInstrument(catalog, 'USDJPY');
  assert.ok(usdjpy);
  const exit = 150;
  const mult = effectiveMultiplier(usdjpy, exit);
  assert.equal(mult, 100_000 / 150);
  const pnl = computePnl('long', 149.5, 150, 1, 0, mult);
  assert.ok(Math.abs(pnl - (0.5 * 100_000) / 150) < 1e-9);
});

test('XAUUSD: 1 lote y 1 $ de movimiento son 100 $', () => {
  const gold = findInstrument(catalog, 'XAUUSD');
  assert.equal(computePnl('long', 2300, 2301, 1, 0, effectiveMultiplier(gold, 2301)), 100);
});

test('sin multiplicador se conserva la fórmula antigua', () => {
  assert.equal(computePnl('long', 10, 12, 3, 1), 5);
});

test('el riesgo de NQ con stop de 10 puntos es 200 $ y permite calcular R', () => {
  const risk = computeRisk(18000, 17990, 1, 20);
  assert.equal(risk, 200);
  const trade = { pnl: 200, riskAmount: risk } as Trade;
  assert.equal(rMultiple(trade), 1);
});

test('canonicalSymbol reconoce el contrato continuo', () => {
  assert.equal(canonicalSymbol('CME_MINI:NQ1!'), 'NQ');
  assert.equal(canonicalSymbol('MNQ1!'), 'MNQ');
  assert.equal(canonicalSymbol('EURUSD'), 'EURUSD');
});
