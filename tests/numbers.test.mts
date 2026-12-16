import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, formatForInput, numberHint, formatSpanish } from '../src/lib/numbers.ts';

const p = parseNumber;

test('coma y punto: el ultimo separador es el decimal', () => {
  for (const k of ['price', 'amount'] as const) {
    assert.equal(p('234.567,50', k), 234567.5);
    assert.equal(p('1,234.56', k), 1234.56);
    assert.equal(p('1.234.567,5', k), 1234567.5);
  }
  assert.ok(Number.isNaN(p('1,23.4', 'price')));
  assert.ok(Number.isNaN(p('1.2,3,4', 'price')));
});

test('separador repetido son miles de 3 cifras', () => {
  assert.equal(p('1.000.000', 'price'), 1000000);
  assert.equal(p('1.000.000', 'amount'), 1000000);
  assert.equal(p('1,000,000', 'amount'), 1000000);
  assert.ok(Number.isNaN(p('1.00.0', 'amount')));
  assert.ok(Number.isNaN(p('1.0000.000', 'amount')));
  assert.ok(Number.isNaN(p('0.000.000', 'amount')));
});

test('una sola coma es siempre decimal', () => {
  assert.equal(p('1,083', 'price'), 1.083);
  assert.equal(p('5,321', 'amount'), 5.321);
  assert.equal(p('12,5', 'amount'), 12.5);
});

test('un solo punto en precios es decimal', () => {
  assert.equal(p('1.083', 'price'), 1.083);
  assert.equal(p('1.20664', 'price'), 1.20664);
});

test('un solo punto en cantidades: miles o decimal segun la regla', () => {
  assert.equal(p('234.567', 'amount'), 234567);
  assert.equal(p('5.321', 'amount'), 5321);
  assert.equal(p('0.125', 'amount'), 0.125);
  assert.equal(p('12.5', 'amount'), 12.5);
  assert.equal(p('1234.567', 'amount'), 1234.567);
  assert.equal(p('1.23', 'amount'), 1.23);
  assert.equal(p('0.500', 'amount'), 0.5);
});

test('espacios, signo y vacio', () => {
  assert.equal(p('1 000 000', 'amount'), 1000000);
  assert.equal(p('-12,5', 'amount'), -12.5);
  assert.equal(p('-5.321', 'amount'), -5321);
  assert.equal(p('', 'amount'), null);
  assert.equal(p('  ', 'price'), null);
  assert.equal(p('-', 'price'), null);
});

test('lo no interpretable es invalido', () => {
  for (const bad of ['abc', '1e5', '--1', '1-', '.', ',', '1.2.3x', '12 a', '+5']) {
    assert.ok(Number.isNaN(p(bad, 'price')), bad);
  }
});

test('formatForInput: coma, sin miles, sin exponente', () => {
  assert.equal(formatForInput(5321), '5321');
  assert.equal(formatForInput(5.321), '5,321');
  assert.equal(formatForInput(1.08341), '1,08341');
  assert.equal(formatForInput(234567), '234567');
  assert.equal(formatForInput(1e-7), '0,0000001');
  assert.equal(formatForInput(1.5e-7), '0,00000015');
  assert.equal(formatForInput(1e21), '1000000000000000000000');
  assert.equal(formatForInput(-2.5e-7), '-0,00000025');
  assert.equal(formatForInput(null), '');
  assert.equal(formatForInput(NaN), '');
});

test('parseNumber(formatForInput(x)) devuelve x', () => {
  const values = [0, 1, -1, 5321, 5.321, 234567, 1.08341, 0.125, 1234.567, 1e-7, 1.5e-7, 1e21, -5321, 999.999, 1.206640001];
  for (const k of ['price', 'amount'] as const) {
    for (const v of values) assert.equal(p(formatForInput(v), k), v, `${v} ${k}`);
  }
});

test('ayuda bajo el campo', () => {
  assert.equal(numberHint('234.567', 'amount')?.text, 'Se guardará: 234.567');
  assert.equal(numberHint('1.083', 'price')?.text, 'Se guardará: 1,083');
  assert.equal(numberHint('5,321', 'amount')?.text, 'Se guardará: 5,321');
  assert.equal(numberHint('12,5', 'amount'), null);
  assert.equal(numberHint('', 'amount'), null);
  assert.deepEqual(numberHint('1.00.0', 'amount'), { text: 'No entiendo este número', invalid: true });
  assert.equal(formatSpanish(1234567.891234), '1.234.567,891234');
  assert.equal(formatSpanish(-5321), '-5.321');
});

test('espacios: solo miles en grupos de 3, tambien duros', () => {
  for (const k of ['price', 'amount'] as const) {
    assert.equal(p('1 000 000', k), 1000000);
    assert.equal(p('1 000,50', k), 1000.5);
    assert.equal(p('1\u00a0000\u202f000', k), 1000000);
    assert.equal(p('-1 000', k), -1000);
    assert.equal(p(' 12,5 ', k), 12.5);
    for (const bad of ['1 5', '100 20', '1 0000', '1000 000', '1 000,5 0', '1 000,5,5', '12 345 6', '1\t000']) {
      assert.ok(Number.isNaN(p(bad, k)), bad);
    }
  }
  assert.equal(numberHint('1 000 000', 'amount')?.text, 'Se guardará: 1.000.000');
  assert.equal(numberHint('1 000,50', 'price')?.text, 'Se guardará: 1.000,5');
  assert.equal(numberHint('1\u00a0000', 'price')?.text, 'Se guardará: 1.000');
  assert.equal(numberHint(' 12,5 ', 'price'), null);
});
