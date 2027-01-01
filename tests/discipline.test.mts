import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDiscipline, liveDayStatus, plannedRiskReward, warningsForSave } from '../src/lib/discipline.ts';
import { dailyStats } from '../src/lib/calc.ts';
import type { Account, Strategy, Trade } from '../src/types.ts';

const strategy: Strategy = {
  id: 'str1',
  name: 'Ruptura',
  description: '',
  markets: 'NQ',
  timeframe: '5m',
  steps: [{ id: 's1', text: 'Paso', critical: true }],
  risk: {
    maxRiskPerTradePct: 1,
    minRiskReward: 2,
    maxRiskPerTradeAmount: 250,
    maxTradesPerDay: 2,
    maxDailyLossPct: 3,
    maxConsecutiveLosses: 2,
  } as Strategy['risk'],
  color: '#fff',
  archived: false,
  createdAt: '',
  updatedAt: '',
};

const account: Account = {
  id: 'acc1',
  name: 'Demo',
  broker: '',
  currency: 'USD',
  initialBalance: 10000,
  kind: 'real',
  color: '#fff',
  strategyId: 'str1',
  archived: false,
  createdAt: '',
};

function trade(partial: Partial<Trade> & Pick<Trade, 'id' | 'pnl' | 'closedAt'>): Trade {
  return {
    accountId: 'acc1',
    backtestId: null,
    symbol: 'NQ',
    direction: 'long',
    openedAt: partial.closedAt ?? '2026-03-10T15:00',
    quantity: 1,
    entryPrice: 18000,
    exitPrice: 18010,
    stopLoss: 17990,
    takeProfit: 18020,
    fees: 0,
    riskAmount: 200,
    strategy: 'Ruptura',
    strategyId: 'str1',
    stepsFollowed: ['s1'],
    stepsTotal: 1,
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

test('plannedRiskReward usa la distancia al stop y al objetivo, no el multiplicador', () => {
  const t = trade({ id: 't', pnl: 200, closedAt: '2026-03-10T16:00' });
  assert.equal(plannedRiskReward(t), 2);
});

test('computeDiscipline detecta exceso de riesgo en dinero', () => {
  const trades = [trade({ id: 't1', pnl: -300, closedAt: '2026-03-10T16:00', riskAmount: 300 })];
  const days = dailyStats(trades, 10000);
  const report = computeDiscipline(trades, [strategy], days);
  const riskAmount = report.checks.find((c) => c.key === 'riskAmount');
  assert.ok(riskAmount);
  assert.equal(riskAmount?.passed, 0);
});

test('computeDiscipline marca el día si se supera el máximo de operaciones', () => {
  const trades = [
    trade({ id: 'a', pnl: 10, closedAt: '2026-03-10T11:00' }),
    trade({ id: 'b', pnl: 10, closedAt: '2026-03-10T12:00' }),
    trade({ id: 'c', pnl: 10, closedAt: '2026-03-10T13:00' }),
  ];
  const report = computeDiscipline(trades, [strategy], dailyStats(trades, 10000));
  const check = report.checks.find((c) => c.key === 'tradesPerDay');
  assert.equal(check?.passed, 0);
});

test('liveDayStatus resume PnL, operaciones y pérdidas seguidas de hoy', () => {
  const day = '2026-03-10';
  const trades = [
    trade({ id: 'a', pnl: -100, closedAt: `${day}T11:00`, openedAt: `${day}T10:00` }),
    trade({ id: 'b', pnl: -50, closedAt: `${day}T12:00`, openedAt: `${day}T11:30` }),
  ];
  const status = liveDayStatus(trades, [strategy], account, day);
  assert.equal(status.pnl, -150);
  assert.equal(status.trades, 2);
  assert.equal(status.consecutiveLosses, 2);
  assert.ok(status.limits.some((l) => l.key === 'consecutiveLosses' && l.breached));
  assert.ok(status.limits.some((l) => l.key === 'tradesPerDay' && l.breached));
});

test('warningsForSave avisa si la nueva operación supera el máximo diario', () => {
  const day = '2026-03-10';
  const existing = [
    trade({ id: 'a', pnl: 10, closedAt: `${day}T11:00`, openedAt: `${day}T10:00` }),
    trade({ id: 'b', pnl: 10, closedAt: `${day}T12:00`, openedAt: `${day}T11:30` }),
  ];
  const draft = trade({ id: 'c', pnl: 10, closedAt: `${day}T13:00`, openedAt: `${day}T12:30` });
  const warnings = warningsForSave(draft, existing, [strategy], account);
  assert.ok(warnings.some((w) => w.key === 'tradesPerDay'));
});

test('warningsForSave avisa si el riesgo de NQ supera el máximo en dinero', () => {
  const draft = trade({ id: 'n', pnl: 0, closedAt: '2026-03-10T16:00', riskAmount: 400 });
  const warnings = warningsForSave(draft, [], [strategy], account);
  assert.ok(warnings.some((w) => w.key === 'riskAmount'));
});
