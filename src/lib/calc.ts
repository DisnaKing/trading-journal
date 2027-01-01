import type { Trade } from '../types';

/* Todas las metricas de la app se calculan aqui a partir de la lista
   de operaciones cerradas. Ninguna cifra se guarda precalculada. */

/** "2026-09-20T14:30" -> "2026-09-20" (sin conversiones de zona horaria). */
export function dayKey(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : toDayKey(new Date(iso));
}

export function toDayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function todayKey(): string {
  return toDayKey(new Date());
}

/** Fecha que cuenta para el resultado: la de cierre, porque es cuando se realiza. */
export function tradeDay(trade: Trade): string {
  return dayKey(trade.closedAt || trade.openedAt);
}

export function isClosed(trade: Trade): boolean {
  return Boolean(trade.closedAt);
}

export function closedTrades(trades: Trade[]): Trade[] {
  return trades.filter(isClosed);
}

export function rMultiple(trade: Trade): number | null {
  if (!trade.riskAmount || trade.riskAmount <= 0) return null;
  return trade.pnl / trade.riskAmount;
}

/**
 * Resultado teorico de un trade a partir de precios, tamaño y multiplicador
 * del instrumento, menos comisiones. `multiplier` es el dinero que vale un
 * movimiento de 1.0 en el precio por 1 de cantidad (NQ = 20, EURUSD lote = 100000).
 */
export function computePnl(
  direction: Trade['direction'],
  entryPrice: number,
  exitPrice: number,
  quantity: number,
  fees: number,
  multiplier = 1
): number {
  const diff = direction === 'long' ? exitPrice - entryPrice : entryPrice - exitPrice;
  const mult = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  return diff * quantity * mult - (fees || 0);
}

/** Riesgo en dinero: distancia al stop × cantidad × multiplicador. */
export function computeRisk(
  entryPrice: number,
  stopLoss: number,
  quantity: number,
  multiplier = 1
): number {
  const mult = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  return Math.abs(entryPrice - stopLoss) * quantity * mult;
}

/* --------------------------- Metricas --------------------------- */

export interface Metrics {
  total: number;
  open: number;
  wins: number;
  losses: number;
  breakeven: number;
  netPnl: number;
  pctPnl: number;
  balance: number;
  winRate: number;
  profitFactor: number;
  grossProfit: number;
  grossLoss: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  avgR: number | null;
  payoff: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  bestTrade: number;
  worstTrade: number;
  currentStreak: number;
  bestStreak: number;
  worstStreak: number;
  totalFees: number;
}

export const EMPTY_METRICS: Metrics = {
  total: 0, open: 0, wins: 0, losses: 0, breakeven: 0,
  netPnl: 0, pctPnl: 0, balance: 0, winRate: 0, profitFactor: 0,
  grossProfit: 0, grossLoss: 0, avgWin: 0, avgLoss: 0, expectancy: 0,
  avgR: null, payoff: 0, maxDrawdown: 0, maxDrawdownPct: 0,
  bestTrade: 0, worstTrade: 0, currentStreak: 0, bestStreak: 0, worstStreak: 0,
  totalFees: 0,
};

export function computeMetrics(trades: Trade[], initialBalance: number): Metrics {
  const closed = closedTrades(trades).sort(byCloseDate);
  const open = trades.length - closed.length;

  if (closed.length === 0) {
    return { ...EMPTY_METRICS, open, balance: initialBalance };
  }

  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let totalFees = 0;
  let rSum = 0;
  let rCount = 0;
  let bestTrade = -Infinity;
  let worstTrade = Infinity;

  // Rachas y drawdown se calculan en la misma pasada, en orden cronologico.
  let streak = 0;
  let bestStreak = 0;
  let worstStreak = 0;
  let balance = initialBalance;
  let peak = initialBalance;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;

  for (const trade of closed) {
    const pnl = trade.pnl;
    totalFees += trade.fees || 0;
    bestTrade = Math.max(bestTrade, pnl);
    worstTrade = Math.min(worstTrade, pnl);

    if (pnl > 0) {
      grossProfit += pnl;
      wins++;
      streak = streak > 0 ? streak + 1 : 1;
      bestStreak = Math.max(bestStreak, streak);
    } else if (pnl < 0) {
      grossLoss += Math.abs(pnl);
      losses++;
      streak = streak < 0 ? streak - 1 : -1;
      worstStreak = Math.min(worstStreak, streak);
    } else {
      breakeven++;
    }

    const r = rMultiple(trade);
    if (r !== null) {
      rSum += r;
      rCount++;
    }

    balance += pnl;
    peak = Math.max(peak, balance);
    const drawdown = peak - balance;
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
      maxDrawdownPct = peak > 0 ? (drawdown / peak) * 100 : 0;
    }
  }

  const netPnl = grossProfit - grossLoss;

  return {
    total: closed.length,
    open,
    wins,
    losses,
    breakeven,
    netPnl,
    pctPnl: initialBalance > 0 ? (netPnl / initialBalance) * 100 : 0,
    balance: initialBalance + netPnl,
    winRate: (wins / closed.length) * 100,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0,
    grossProfit,
    grossLoss,
    avgWin: wins > 0 ? grossProfit / wins : 0,
    avgLoss: losses > 0 ? grossLoss / losses : 0,
    expectancy: netPnl / closed.length,
    avgR: rCount > 0 ? rSum / rCount : null,
    payoff: losses > 0 && wins > 0 ? grossProfit / wins / (grossLoss / losses) : 0,
    maxDrawdown,
    maxDrawdownPct,
    bestTrade,
    worstTrade,
    currentStreak: streak,
    bestStreak,
    worstStreak: Math.abs(worstStreak),
    totalFees,
  };
}

function byCloseDate(a: Trade, b: Trade): number {
  return (a.closedAt || a.openedAt).localeCompare(b.closedAt || b.openedAt);
}

/* ------------------------ Resultado por dia ------------------------ */

export interface DayStat {
  day: string;
  pnl: number;
  /** Porcentaje sobre el balance con el que se empezo ese dia. */
  pct: number;
  startBalance: number;
  endBalance: number;
  trades: number;
  wins: number;
  losses: number;
}

/**
 * Agrupa las operaciones cerradas por dia y calcula el porcentaje diario
 * sobre el balance con el que se abrio la jornada (no sobre el capital inicial).
 */
export function dailyStats(trades: Trade[], initialBalance: number): Map<string, DayStat> {
  const byDay = new Map<string, Trade[]>();
  for (const trade of closedTrades(trades)) {
    const day = tradeDay(trade);
    const list = byDay.get(day);
    if (list) list.push(trade);
    else byDay.set(day, [trade]);
  }

  const days = [...byDay.keys()].sort();
  const result = new Map<string, DayStat>();
  let balance = initialBalance;

  for (const day of days) {
    const dayTrades = byDay.get(day)!;
    let pnl = 0;
    let wins = 0;
    let losses = 0;
    for (const trade of dayTrades) {
      pnl += trade.pnl;
      if (trade.pnl > 0) wins++;
      else if (trade.pnl < 0) losses++;
    }
    const startBalance = balance;
    balance += pnl;
    result.set(day, {
      day,
      pnl,
      pct: startBalance > 0 ? (pnl / startBalance) * 100 : 0,
      startBalance,
      endBalance: balance,
      trades: dayTrades.length,
      wins,
      losses,
    });
  }

  return result;
}

export interface EquityPoint {
  day: string;
  balance: number;
  pnl: number;
}

/** Curva de capital dia a dia, empezando por el capital inicial. */
export function equityCurve(trades: Trade[], initialBalance: number): EquityPoint[] {
  const stats = [...dailyStats(trades, initialBalance).values()];
  if (stats.length === 0) return [];
  const first = stats[0];
  const points: EquityPoint[] = [{ day: first.day, balance: initialBalance, pnl: 0 }];
  for (const stat of stats) {
    points.push({ day: stat.day, balance: stat.endBalance, pnl: stat.pnl });
  }
  return points;
}

/* --------------------------- Calendario --------------------------- */

export interface CalendarCell {
  day: string;
  date: Date;
  inMonth: boolean;
  isToday: boolean;
}

/** Rejilla de 6 semanas que empieza en lunes, como los calendarios de aqui. */
export function monthGrid(year: number, month: number): CalendarCell[] {
  const first = new Date(year, month, 1);
  // getDay(): 0 = domingo. Lo giramos para que lunes sea 0.
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  const today = todayKey();

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const day = toDayKey(date);
    cells.push({ day, date, inMonth: date.getMonth() === month, isToday: day === today });
  }
  return cells;
}

/** Resultado agregado de un conjunto de dias (una semana, un mes...). */
export function sumDays(stats: Map<string, DayStat>, days: string[]) {
  let pnl = 0;
  let trades = 0;
  let green = 0;
  let red = 0;
  for (const day of days) {
    const stat = stats.get(day);
    if (!stat) continue;
    pnl += stat.pnl;
    trades += stat.trades;
    if (stat.pnl > 0) green++;
    else if (stat.pnl < 0) red++;
  }
  return { pnl, trades, green, red };
}

/* ------------------------- Agrupaciones ------------------------- */

export interface GroupStat {
  key: string;
  trades: number;
  pnl: number;
  wins: number;
  winRate: number;
}

/** Rendimiento agrupado por simbolo, estrategia, sesion, etiqueta... */
export function groupPerformance(trades: Trade[], keyOf: (t: Trade) => string | string[]): GroupStat[] {
  const map = new Map<string, { trades: number; pnl: number; wins: number }>();

  for (const trade of closedTrades(trades)) {
    const raw = keyOf(trade);
    const keys = Array.isArray(raw) ? raw : [raw];
    for (const key of keys) {
      if (!key) continue;
      const entry = map.get(key) || { trades: 0, pnl: 0, wins: 0 };
      entry.trades++;
      entry.pnl += trade.pnl;
      if (trade.pnl > 0) entry.wins++;
      map.set(key, entry);
    }
  }

  return [...map.entries()]
    .map(([key, value]) => ({
      key,
      trades: value.trades,
      pnl: value.pnl,
      wins: value.wins,
      winRate: value.trades > 0 ? (value.wins / value.trades) * 100 : 0,
    }))
    .sort((a, b) => b.pnl - a.pnl);
}

/** Resultado por dia de la semana (lunes a domingo). */
export function weekdayPerformance(trades: Trade[]): GroupStat[] {
  const names = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const stats = groupPerformance(trades, (trade) => {
    const [y, m, d] = tradeDay(trade).split('-').map(Number);
    return names[(new Date(y, m - 1, d).getDay() + 6) % 7];
  });
  return stats.sort((a, b) => names.indexOf(a.key) - names.indexOf(b.key));
}
