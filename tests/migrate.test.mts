import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDb } from '../src/lib/migrate.ts';
import { findInstrument } from '../src/lib/instruments.ts';
import { createRequire } from 'node:module';
const db = createRequire(import.meta.url)('../electron/db.js') as {
  validateImport: (parsed: unknown) => { version: number; trades: { id: string }[] };
};

const dir = dirname(fileURLToPath(import.meta.url));
const oldData = JSON.parse(readFileSync(join(dir, 'fixtures/old-data.json'), 'utf8'));
const oldBackup = JSON.parse(readFileSync(join(dir, 'fixtures/old-backup.json'), 'utf8'));

test('migra data.json antiguo: catálogo, estrategia por operación y PnL automático de NQ', () => {
  const migrated = migrateDb(oldData);
  assert.equal(migrated.version, 3);
  assert.deepEqual(migrated.trades.find((t) => t.id === 'trd_auto_nq')?.mistakeTags, []);
  assert.equal(migrated.missedTrades.length, 0);
  assert.ok(migrated.settings.preSessionTemplate.length > 0);
  assert.equal(migrated.settings.fontScale, 100);
  assert.equal(migrated.settings.reduceMotion, false);
  assert.equal(migrated.settings.highContrast, false);
  assert.equal(migrated.settings.colorBlind, false);
  assert.ok(migrated.instruments.length >= 4);
  assert.ok(findInstrument(migrated.instruments, 'NQ'));
  assert.ok(findInstrument(migrated.instruments, 'EURUSD'));

  const auto = migrated.trades.find((t) => t.id === 'trd_auto_nq')!;
  assert.equal(auto.strategyId, 'str_old');
  assert.equal(auto.strategy, 'Ruptura');
  assert.equal(auto.pnl, 200);
  assert.equal(auto.riskAmount, 200);
  assert.equal(auto.pnlManual, false);

  const manual = migrated.trades.find((t) => t.id === 'trd_manual_nq')!;
  assert.equal(manual.pnl, 195.5);
  assert.equal(manual.pnlManual, true);
  assert.equal(manual.riskAmount, 200);
});

test('la migración es idempotente', () => {
  const once = migrateDb(oldData);
  const twice = migrateDb(once);
  assert.equal(twice.version, 3);
  assert.equal(twice.trades.find((t) => t.id === 'trd_auto_nq')?.pnl, 200);
  assert.equal(twice.trades.find((t) => t.id === 'trd_manual_nq')?.pnl, 195.5);
  assert.equal(twice.instruments.length, once.instruments.length);
});

test('una instalación nueva recibe el catálogo por defecto', () => {
  const migrated = migrateDb({ version: 2, accounts: [], strategies: [], trades: [], backtests: [], journals: [], instruments: [], csvMappings: [] });
  assert.ok(migrated.instruments.some((i) => i.symbol === 'NQ'));
  assert.ok(migrated.instruments.some((i) => i.symbol === 'MES'));
});

test('una copia JSON antigua sin versión se importa y se migra', async () => {
  const imported = db.validateImport(oldBackup);
  assert.equal(imported.version, 1);
  const migrated = migrateDb(imported);
  const trade = migrated.trades[0];
  assert.equal(trade.strategyId, 'str_bk');
  // 10 pips a la baja en corto, 1 lote: +100
  assert.equal(trade.pnl, 100);
  assert.equal(trade.riskAmount, 100);
});
