import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  durationBucket,
  durationPerformance,
  excursionMoney,
  groupPerformance,
  maeMfeReport,
  mistakeCosts,
} from '../src/lib/calc.ts';
import { migrateDb, emptyDatabase } from '../src/lib/migrate.ts';
import { fundedStatus } from '../src/lib/funded.ts';
import { tradesToCsv } from '../src/lib/exportCsv.ts';
import { missedByStrategy } from '../src/lib/missed.ts';
import { seedDemoData } from '../src/lib/demo.ts';
import type { Account, MissedTrade, Trade } from '../src/types.ts';

const dir = dirname(fileURLToPath(import.meta.url));
const oldData = JSON.parse(readFileSync(join(dir, 'fixtures/old-data.json'), 'utf8'));
const oldBackup = JSON.parse(readFileSync(join(dir, 'fixtures/old-backup.json'), 'utf8'));
const v2Data = JSON.parse(readFileSync(join(dir, 'fixtures/v2-data.json'), 'utf8'));
const db = createRequire(import.meta.url)('../electron/db.js') as {
  validateImport: (parsed: unknown) => { version: number };
  createManager: (opts: { userDir: string }) => { load: () => Promise<{ db: { version: number; trades: { pnl: number }[] } }> };
};

function trade(partial: Partial<Trade> & Pick<Trade, 'id' | 'pnl'>): Trade {
  return {
    accountId: 'acc1',
    backtestId: null,
    symbol: 'NQ',
    direction: 'long',
    openedAt: '2026-03-10T15:00',
    closedAt: '2026-03-10T15:20',
    quantity: 1,
    entryPrice: 18000,
    exitPrice: 18010,
    stopLoss: 17990,
    takeProfit: 18020,
    fees: 0,
    riskAmount: 200,
    strategy: 'Ruptura',
    strategyId: 'str1',
    stepsFollowed: [],
    stepsTotal: 0,
    session: 'ny',
    tags: [],
    mistakeTags: [],
    emotionBefore: null,
    emotionAfter: null,
    maePrice: null,
    mfePrice: null,
    execution: null,
    notes: '',
    images: [],
    createdAt: '',
    updatedAt: '',
    ...partial,
  };
}

test('groupPerformance incluye factor de beneficio, esperanza y R media', () => {
  const stats = groupPerformance(
    [
      trade({ id: 'a', pnl: 200, strategy: 'Ruptura' }),
      trade({ id: 'b', pnl: -100, strategy: 'Ruptura', riskAmount: 100 }),
      trade({ id: 'c', pnl: 50, strategy: 'Media', riskAmount: 50 }),
    ],
    (t) => t.strategy
  );
  const ruptura = stats.find((s) => s.key === 'Ruptura')!;
  assert.equal(ruptura.trades, 2);
  assert.equal(ruptura.pnl, 100);
  assert.equal(ruptura.profitFactor, 2);
  assert.equal(ruptura.expectancy, 50);
  assert.equal(ruptura.avgR, (1 + -1) / 2);
});

test('el desglose por duración agrupa y ordena los tramos', () => {
  assert.equal(durationBucket(trade({ id: 'a', pnl: 1, openedAt: '2026-03-10T15:00', closedAt: '2026-03-10T15:03' })), 'Menos de 5 min');
  assert.equal(durationBucket(trade({ id: 'b', pnl: 1, openedAt: '2026-03-10T15:00', closedAt: '2026-03-10T15:20' })), '15–60 min');
  assert.equal(durationBucket(trade({ id: 'c', pnl: 1, openedAt: '2026-03-10T15:00', closedAt: '2026-03-11T10:00' })), 'Varios días');
  const rows = durationPerformance([
    trade({ id: 'a', pnl: 10, openedAt: '2026-03-10T15:00', closedAt: '2026-03-10T15:03' }),
    trade({ id: 'b', pnl: 20, openedAt: '2026-03-10T15:00', closedAt: '2026-03-10T16:30' }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.key),
    ['Menos de 5 min', '1–4 h']
  );
});

test('el coste de un error suma las pérdidas de las operaciones marcadas', () => {
  const costs = mistakeCosts([
    trade({ id: 'a', pnl: -150, mistakeTags: ['FOMO'] }),
    trade({ id: 'b', pnl: 80, mistakeTags: ['FOMO'] }),
    trade({ id: 'c', pnl: -40, mistakeTags: ['Revancha'] }),
  ]);
  assert.equal(costs[0].key, 'FOMO');
  assert.equal(costs[0].cost, 150);
  assert.equal(costs[0].pnl, -70);
  assert.equal(costs[1].cost, 40);
});

test('MAE y MFE en dinero y análisis de stop/objetivo', () => {
  const long = trade({
    id: 'a',
    pnl: 100,
    maePrice: 17985,
    mfePrice: 18025,
    exitPrice: 18010,
    takeProfit: 18020,
    riskAmount: 200,
  });
  assert.equal(excursionMoney(long, 17985, 20, 'mae'), 300);
  assert.equal(excursionMoney(long, 18025, 20, 'mfe'), 500);
  const report = maeMfeReport([long], () => 20);
  assert.equal(report.withMae, 1);
  assert.equal(report.maeBeyondStop, 1);
  assert.equal(report.leftOnTable, 1);
  assert.ok(report.avgMaeR !== null && Math.abs(report.avgMaeR - 1.5) < 1e-9);
});

test('drawdown estático y trailing, pérdida diaria y días mínimos', () => {
  const account: Account = {
    id: 'acc1',
    name: 'Fondeo',
    broker: '',
    currency: 'USD',
    initialBalance: 50000,
    kind: 'fondeo',
    color: '#fff',
    strategyId: null,
    profitTarget: 3000,
    maxDrawdown: 2000,
    dailyLossLimit: 1000,
    drawdownMode: 'trailing',
    minDays: 5,
    archived: false,
    createdAt: '',
  };
  const trades = [
    trade({ id: 'a', pnl: 1000, closedAt: '2026-03-10T16:00', openedAt: '2026-03-10T15:00' }),
    trade({ id: 'b', pnl: -1500, closedAt: '2026-03-11T16:00', openedAt: '2026-03-11T15:00' }),
  ];
  const trailing = fundedStatus(account, trades, '2026-03-11');
  assert.equal(trailing.peak, 51000);
  assert.equal(trailing.balance, 49500);
  assert.equal(trailing.drawdown, 1500);
  assert.equal(trailing.dailyPnl, -1500);
  assert.ok(trailing.breached.includes('dailyLossLimit'));
  assert.equal(trailing.tradingDays, 2);

  const staticDd = fundedStatus({ ...account, drawdownMode: 'static' }, trades, '2026-03-11');
  assert.equal(staticDd.drawdown, 500);
});

test('exportar CSV incluye psicología, MAE/MFE y escapa las notas', () => {
  const csv = tradesToCsv(
    [trade({ id: 't1', pnl: 200, notes: 'dijo "hola"', mistakeTags: ['FOMO'], emotionBefore: 'Ansiedad', maePrice: 17990 })],
    []
  );
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /emocion_antes/);
  assert.match(csv, /Ansiedad/);
  assert.match(csv, /FOMO/);
  assert.match(csv, /"dijo ""hola"""/);
});

test('los setups no tomados se agrupan por estrategia', () => {
  const missed: MissedTrade[] = [
    {
      id: 'm1',
      accountId: 'acc1',
      symbol: 'NQ',
      direction: 'long',
      seenAt: '2026-03-10T15:00',
      strategy: 'Ruptura',
      strategyId: 'str1',
      session: 'ny',
      entryPrice: 18000,
      stopLoss: 17990,
      takeProfit: 18020,
      outcome: 'objetivo',
      hypotheticalR: 2,
      reason: 'duda',
      notes: '',
      tags: [],
      images: [],
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'm2',
      accountId: 'acc1',
      symbol: 'ES',
      direction: 'short',
      seenAt: '2026-03-10T16:00',
      strategy: 'Ruptura',
      strategyId: 'str1',
      session: 'ny',
      entryPrice: 5000,
      stopLoss: 5010,
      takeProfit: 4980,
      outcome: 'stop',
      hypotheticalR: null,
      reason: 'tarde',
      notes: '',
      tags: [],
      images: [],
      createdAt: '',
      updatedAt: '',
    },
  ];
  const rows = missedByStrategy(missed);
  assert.equal(rows[0].key, 'Ruptura');
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].hits, 1);
  assert.equal(rows[0].stops, 1);
  assert.equal(rows[0].avgR, 0.5);
});

test('v1, v2 y copias sin versión migran a v3 sin pisar el PnL ya recalculado', () => {
  const fromV1 = migrateDb(oldData);
  assert.equal(fromV1.version, 3);
  assert.equal(fromV1.trades.find((t) => t.id === 'trd_auto_nq')?.pnl, 200);

  const fromV2 = migrateDb(v2Data);
  assert.equal(fromV2.version, 3);
  assert.equal(fromV2.trades[0].pnl, 200);
  assert.deepEqual(fromV2.trades[0].mistakeTags, []);
  assert.equal(fromV2.accounts[0].drawdownMode, 'static');
  assert.ok(Array.isArray(fromV2.journals[0].preSession));
  assert.equal(fromV2.missedTrades.length, 0);

  const twice = migrateDb(fromV2);
  assert.equal(twice.trades[0].pnl, 200);
  assert.equal(twice.version, 3);
});

test('en modo navegador una copia sin versión no hereda la versión vigente', () => {
  // El fallo de la fase 1: { ...EMPTY, ...backup } ponía version 2/3 y se saltaba el multiplicador.
  const emptied = { ...emptyDatabase(), ...oldBackup };
  const skipped = migrateDb(emptied);
  // Si alguien volviera a mezclar EMPTY, este assert documenta el riesgo; el camino correcto no mezcla.
  const correct = migrateDb(oldBackup);
  assert.equal(correct.trades[0].pnl, 100);
  assert.equal(correct.version, 3);
  // Con la mezcla, emptyDatabase ya es v3: el PnL antiguo se queda sin multiplicador.
  assert.equal(skipped.trades[0].pnl, 0.001);

  const imported = db.validateImport(oldBackup);
  assert.equal(imported.version, 1);
  const migrated = migrateDb(imported);
  assert.equal(migrated.trades[0].pnl, 100);
});

test('en escritorio una copia v1, v2 o sin versión carga y migra igual', async () => {
  const cases = [
    { name: 'v1', data: oldData, pnl: 200 },
    { name: 'v2', data: v2Data, pnl: 200 },
    { name: 'sin-version', data: oldBackup, pnl: 100 },
  ];
  for (const item of cases) {
    const userDir = mkdtempSync(join(tmpdir(), 'tj-mig-'));
    try {
      writeFileSync(join(userDir, 'data.json'), JSON.stringify(item.data));
      const loaded = await db.createManager({ userDir }).load();
      if (item.name === 'sin-version') assert.equal(loaded.db.version, 1);
      const migrated = migrateDb(loaded.db);
      assert.equal(migrated.version, 3, item.name);
      assert.equal(migrated.trades[0].pnl, item.pnl, item.name);
    } finally {
      rmSync(userDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  }
});

test('en los datos de ejemplo el MAE cubre la pérdida y el MFE cubre la ganancia', () => {
  const demo = seedDemoData(emptyDatabase());
  assert.ok(demo.trades.length > 20);
  for (const trade of demo.trades) {
    if (trade.exitPrice === null || trade.maePrice === null || trade.mfePrice === null) continue;
    if (trade.direction === 'long') {
      assert.ok(trade.maePrice <= Math.min(trade.entryPrice, trade.exitPrice) + 1e-9, trade.id);
      assert.ok(trade.mfePrice >= Math.max(trade.entryPrice, trade.exitPrice) - 1e-9, trade.id);
    } else {
      assert.ok(trade.maePrice >= Math.max(trade.entryPrice, trade.exitPrice) - 1e-9, trade.id);
      assert.ok(trade.mfePrice <= Math.min(trade.entryPrice, trade.exitPrice) + 1e-9, trade.id);
    }
  }
});
