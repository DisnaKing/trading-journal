import type { Account, DrawdownMode, Trade } from '../types';
import { closedTrades, todayKey, tradeDay } from './calc';

export interface FundedStatus {
  balance: number;
  peak: number;
  profit: number;
  profitTarget: number | null;
  drawdown: number;
  maxDrawdown: number | null;
  drawdownMode: DrawdownMode;
  /** Equity mínima permitida según el modo de pérdida máxima. */
  floor: number | null;
  dailyPnl: number;
  dailyLossLimit: number | null;
  tradingDays: number;
  minDays: number | null;
  breached: string[];
}

function chronological(trades: Trade[]): Trade[] {
  return [...closedTrades(trades)].sort((a, b) =>
    (a.closedAt || a.openedAt).localeCompare(b.closedAt || b.openedAt)
  );
}

/** Días distintos con al menos una operación cerrada. */
export function tradingDaysOf(trades: Trade[]): number {
  return new Set(closedTrades(trades).map(tradeDay)).size;
}

/**
 * Foto de una cuenta de fondeo: objetivo, pérdida diaria, drawdown
 * estático o trailing y días mínimos.
 */
export function fundedStatus(account: Account, trades: Trade[], day = todayKey()): FundedStatus {
  const scoped = trades.filter((t) => t.accountId === account.id && !t.backtestId);
  const closed = chronological(scoped);
  let balance = account.initialBalance;
  let peak = account.initialBalance;
  for (const trade of closed) {
    balance += trade.pnl;
    peak = Math.max(peak, balance);
  }

  const mode: DrawdownMode = account.drawdownMode === 'trailing' ? 'trailing' : 'static';
  const maxDrawdown = account.maxDrawdown ?? null;
  const drawdown = mode === 'trailing' ? peak - balance : Math.max(0, account.initialBalance - balance);
  const floor =
    maxDrawdown !== null && maxDrawdown > 0
      ? mode === 'trailing'
        ? peak - maxDrawdown
        : account.initialBalance - maxDrawdown
      : null;

  const dailyPnl = closed.filter((t) => tradeDay(t) === day).reduce((sum, t) => sum + t.pnl, 0);
  const dailyLossLimit = account.dailyLossLimit ?? null;
  const tradingDays = tradingDaysOf(scoped);
  const minDays = account.minDays ?? null;
  const profit = balance - account.initialBalance;
  const profitTarget = account.profitTarget ?? null;

  const breached: string[] = [];
  if (dailyLossLimit !== null && dailyLossLimit > 0 && dailyPnl <= -dailyLossLimit + 0.01) {
    breached.push('dailyLossLimit');
  }
  if (floor !== null && balance <= floor + 0.01) {
    breached.push('maxDrawdown');
  }

  return {
    balance,
    peak,
    profit,
    profitTarget,
    drawdown,
    maxDrawdown,
    drawdownMode: mode,
    floor,
    dailyPnl,
    dailyLossLimit,
    tradingDays,
    minDays,
    breached,
  };
}

export function hasFundedRules(account: Account | null): boolean {
  if (!account) return false;
  return Boolean(
    account.kind === 'fondeo' ||
      account.dailyLossLimit ||
      account.maxDrawdown ||
      account.profitTarget ||
      account.minDays
  );
}
