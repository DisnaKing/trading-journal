import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProposedTrades, groupExecutions, mapExecutions, parseCsv, suggestMapping } from '../src/lib/csv.ts';
import { defaultInstruments } from '../src/lib/instruments.ts';

const catalog = defaultInstruments((p) => `${p}_csv`);

test('parsea CSV con comillas y detecta el delimitador', () => {
  const parsed = parseCsv('Symbol,Side,Qty\n"NQ1!",Buy,1\n');
  assert.deepEqual(parsed.headers, ['Symbol', 'Side', 'Qty']);
  assert.equal(parsed.rows[0].Symbol, 'NQ1!');
});

test('sugiere columnas a partir de encabezados sin imponer un formato oficial', () => {
  const suggested = suggestMapping(['Symbol', 'Side', 'Quantity', 'Fill price', 'Status', 'Closing time']);
  assert.equal(suggested.symbol, 'Symbol');
  assert.equal(suggested.side, 'Side');
  assert.equal(suggested.fillPrice, 'Fill price');
});

test('agrupa compra y venta de NQ en una operación y aplica el multiplicador', () => {
  const csv = [
    'Symbol,Side,Quantity,Fill price,Status,Closing time,Commission,Order id',
    'NQ,Buy,1,18000,Filled,2026-03-10 15:30:00,2,1',
    'NQ,Sell,1,18010,Filled,2026-03-10 16:00:00,2,2',
    'NQ,Buy,1,18020,Cancelled,2026-03-10 16:10:00,0,3',
  ].join('\n');
  const parsed = parseCsv(csv);
  const columns = suggestMapping(parsed.headers);
  const { trades, skipped } = buildProposedTrades(
    parsed,
    { columns, mode: 'executions', filledStatus: 'Filled' },
    catalog,
    []
  );
  assert.equal(skipped.length, 1);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].direction, 'long');
  assert.equal(trades[0].quantity, 1);
  assert.equal(trades[0].pnl, 200 - 4);
  assert.equal(trades[0].fees, 4);
});

test('detecta duplicados por huella', () => {
  const csv = ['Symbol,Side,Quantity,Price,Time', 'ES,Buy,1,5000,2026-03-10T15:30', 'ES,Sell,1,5002,2026-03-10T15:40'].join(
    '\n'
  );
  const parsed = parseCsv(csv);
  const columns = suggestMapping(parsed.headers);
  const first = buildProposedTrades(parsed, { columns, mode: 'executions', filledStatus: null }, catalog, []);
  const existing = [
    {
      id: 't',
      symbol: first.trades[0].symbol,
      direction: first.trades[0].direction,
      openedAt: first.trades[0].openedAt,
      closedAt: first.trades[0].closedAt,
      quantity: first.trades[0].quantity,
      entryPrice: first.trades[0].entryPrice,
      exitPrice: first.trades[0].exitPrice,
      importKey: first.trades[0].importKey,
    },
  ];
  const second = buildProposedTrades(parsed, { columns, mode: 'executions', filledStatus: null }, catalog, existing as never);
  assert.equal(second.trades[0].duplicate, true);
});

test('el mapeo genérico conserva 10 lotes de EURUSD y no los toma como unidades', () => {
  const csv = [
    'Symbol,Side,Quantity,Price,Time',
    'EURUSD,Buy,10,1.10000,2026-03-10T15:30',
    'EURUSD,Sell,10,1.10100,2026-03-10T16:00',
  ].join('\n');
  const parsed = parseCsv(csv);
  const columns = suggestMapping(parsed.headers);
  const kept = buildProposedTrades(parsed, { columns, mode: 'executions', filledStatus: null }, catalog, []);
  assert.equal(kept.trades[0].quantity, 10);
  assert.equal(kept.trades[0].pnl, 1000);

  const asUnits = buildProposedTrades(parsed, { columns, mode: 'executions', filledStatus: null }, catalog, [], 'units');
  assert.equal(asUnits.trades[0].quantity, 10 / 100_000);
});

test('FIFO: una venta parcial deja la operación abierta', () => {
  const executions = mapExecutions(
    [
      { Symbol: 'NQ', Side: 'Buy', Quantity: '2', Price: '18000', Time: '2026-03-10T15:00' },
      { Symbol: 'NQ', Side: 'Sell', Quantity: '1', Price: '18010', Time: '2026-03-10T15:10' },
    ],
    { columns: { symbol: 'Symbol', side: 'Side', quantity: 'Quantity', price: 'Price', time: 'Time' }, filledStatus: null }
  ).executions;
  const grouped = groupExecutions(executions);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].exitQty, 1);
});
