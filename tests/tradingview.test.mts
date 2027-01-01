import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultInstruments } from '../src/lib/instruments.ts';
import { detectTradingViewFormat, importTradingViewCsv, parseBalanceHistory } from '../src/lib/tradingview.ts';
import { parseCsv, parseCsvTime } from '../src/lib/csv.ts';
import { proposedToDraft } from '../src/lib/csv.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/tradingview');
const read = (name: string) => readFileSync(join(dir, name), 'utf8');
const catalog = defaultInstruments((p) => `${p}_tv`);

const orders = read('order-history.csv');
const trades = read('trade-list.csv');
const balance = read('balance-history.csv');
const log = read('account-log.csv');

test('detecta los cuatro formatos de TradingView por encabezados', () => {
  assert.equal(detectTradingViewFormat(parseCsv(orders).headers), 'order-history');
  assert.equal(detectTradingViewFormat(parseCsv(trades).headers), 'trade-list');
  assert.equal(detectTradingViewFormat(parseCsv(balance).headers), 'balance-history');
  assert.equal(detectTradingViewFormat(parseCsv(log).headers), 'account-log');
});

test('parsea fechas del listado de operaciones', () => {
  assert.equal(parseCsvTime('Sep 23, 2026, 15:49'), '2026-09-23T15:49');
  assert.equal(parseCsvTime('Oct 6, 2026, 12:06'), '2026-10-06T12:06');
});

test('historial de órdenes: solo Filled, agrupa y normaliza FX_IDC/OANDA a EURUSD', () => {
  const result = importTradingViewCsv({
    mainText: orders,
    instruments: catalog,
    existing: [],
    accountCurrency: 'EUR',
  });
  assert.equal(result.format, 'order-history');
  assert.equal(result.trades.length, 4);
  assert.ok(result.skipped.length > 0);
  assert.ok(result.trades.every((t) => t.symbol === 'EURUSD'));
  const last = result.trades.find((t) => t.closedAt === '2026-10-06T12:06')!;
  assert.equal(last.direction, 'short');
  assert.equal(last.entryPrice, 1.12509);
  assert.equal(last.exitPrice, 1.12482);
  assert.ok(Math.abs(last.quantity - 4444 / 100_000) < 1e-10);
});

test('historial de órdenes + balance: PnL realizado en EUR', () => {
  const result = importTradingViewCsv({
    mainText: orders,
    balanceText: balance,
    instruments: catalog,
    existing: [],
    accountCurrency: 'EUR',
  });
  const pnls = result.trades.map((t) => t.pnl).sort((a, b) => a - b);
  assert.deepEqual(pnls, [-101.04, 0.39, 1.07, 23.37]);
  assert.ok(result.trades.every((t) => t.pnlManual));
});

test('listado de operaciones empareja Entry/Exit por Trade number y usa Net PnL EUR', () => {
  const result = importTradingViewCsv({
    mainText: trades,
    instruments: catalog,
    existing: [],
    accountCurrency: 'EUR',
  });
  assert.equal(result.format, 'trade-list');
  assert.equal(result.trades.length, 4);
  const first = result.trades.find((t) => t.openedAt === '2026-09-22T13:43')!;
  assert.equal(first.direction, 'short');
  assert.equal(first.entryPrice, 1.14607);
  assert.equal(first.exitPrice, 1.13996);
  assert.equal(first.pnl, 23.37);
  assert.equal(first.closedAt, '2026-09-23T15:49');
});

test('reimportar el mismo listado marca duplicados; órdenes y listado también cruzan', () => {
  const first = importTradingViewCsv({
    mainText: trades,
    instruments: catalog,
    existing: [],
    accountCurrency: 'EUR',
  });
  const stored = first.trades.map((t, i) => ({
    ...proposedToDraft(t, 'acc', null),
    id: `t${i}`,
    createdAt: '',
    updatedAt: '',
  }));
  const again = importTradingViewCsv({
    mainText: trades,
    instruments: catalog,
    existing: stored,
    accountCurrency: 'EUR',
  });
  assert.ok(again.trades.every((t) => t.duplicate));

  const fromOrders = importTradingViewCsv({
    mainText: orders,
    balanceText: balance,
    instruments: catalog,
    existing: stored,
    accountCurrency: 'EUR',
  });
  assert.ok(fromOrders.trades.every((t) => t.duplicate));
});

test('el registro de cuenta no genera operaciones', () => {
  const result = importTradingViewCsv({
    mainText: log,
    instruments: catalog,
    existing: [],
    accountCurrency: 'EUR',
  });
  assert.equal(result.format, 'account-log');
  assert.equal(result.trades.length, 0);
  assert.ok(result.warnings[0].includes('registro de cuenta'));
});

test('el historial de balance extrae cierres con rate', () => {
  const closes = parseBalanceHistory(parseCsv(balance));
  assert.equal(closes.length, 4);
  assert.equal(closes[0].currency, 'EUR');
  assert.ok(closes[0].rate && closes[0].rate < 1);
});

test('los futuros en el importador genérico siguen en contratos, no en unidades', () => {
  const csv = ['Symbol,Side,Quantity,Fill price,Status,Closing time', 'NQ,Buy,1,18000,Filled,2026-03-10 15:30:00', 'NQ,Sell,1,18010,Filled,2026-03-10 16:00:00'].join(
    '\n'
  );
  // El preset de órdenes de TradingView también vale para futuros en USD.
  const result = importTradingViewCsv({
    mainText: csv,
    instruments: catalog,
    existing: [],
    accountCurrency: 'USD',
  });
  assert.equal(result.trades[0].quantity, 1);
  assert.equal(result.trades[0].pnl, 200);
});
