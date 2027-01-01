import type { Account, RiskPlan, Strategy, Trade } from '../types';
import { type DayStat, closedTrades, todayKey, tradeDay } from './calc';
import { fundedStatus, hasFundedRules } from './funded';
import { money } from './format';

/* Mide hasta qué punto se ha operado según lo planeado.
   Son dos cosas distintas y se calculan por separado:

   - El seguimiento del PLAN sale de los pasos que marcaste al guardar
     cada operación: es lo que tú declaras.
   - El cumplimiento del RIESGO se calcula solo, comparando lo que hiciste
     con los límites de la estrategia. Ahí no hay nada que declarar. */

/** Porcentaje de pasos del plan marcados en una operación. */
export function planAdherence(trade: Trade): number | null {
  if (!trade.stepsTotal) return null;
  return (trade.stepsFollowed.length / trade.stepsTotal) * 100;
}

/** Ratio beneficio/riesgo con el que se planteó la operación. */
export function plannedRiskReward(trade: Trade): number | null {
  if (trade.stopLoss === null || trade.takeProfit === null || !trade.entryPrice) return null;
  const risk = Math.abs(trade.entryPrice - trade.stopLoss);
  const reward = Math.abs(trade.takeProfit - trade.entryPrice);
  if (risk <= 0) return null;
  return reward / risk;
}

export interface RiskCheck {
  key: string;
  label: string;
  /** Explicación corta del límite, tal y como está configurado. */
  limit: string;
  /** Cuántas veces se pudo comprobar. */
  total: number;
  passed: number;
  /** Ámbito: por operación o por jornada. */
  scope: 'operación' | 'jornada';
}

export interface StepStat {
  id: string;
  text: string;
  critical: boolean;
  followed: number;
  total: number;
  rate: number;
}

export interface DisciplineReport {
  /** Operaciones que tenían un plan con pasos. */
  tradesWithPlan: number;
  /** Media de los porcentajes de seguimiento de cada operación. */
  planAverage: number | null;
  /** Operaciones con todos los pasos marcados. */
  perfectTrades: number;
  /** Operaciones a las que les faltó algún paso marcado como crítico. */
  criticalMisses: number;

  checks: RiskCheck[];
  /** Porcentaje de comprobaciones de riesgo superadas. */
  riskScore: number | null;

  /** Media de las dos anteriores, para tener una sola cifra. */
  overall: number | null;

  steps: StepStat[];
  /** Comparación de resultado entre operar con el plan y saltárselo. */
  pnlWithPlan: number;
  pnlWithoutPlan: number;
  tradesWithoutPlan: number;
}

const EMPTY: DisciplineReport = {
  tradesWithPlan: 0,
  planAverage: null,
  perfectTrades: 0,
  criticalMisses: 0,
  checks: [],
  riskScore: null,
  overall: null,
  steps: [],
  pnlWithPlan: 0,
  pnlWithoutPlan: 0,
  tradesWithoutPlan: 0,
};

/** Umbral a partir del cual se considera que una operación siguió el plan. */
export const PLAN_OK_THRESHOLD = 80;

export function computeDiscipline(
  trades: Trade[],
  strategies: Strategy[],
  days: Map<string, DayStat>
): DisciplineReport {
  const closed = closedTrades(trades).filter((t) => t.strategyId);
  if (closed.length === 0) return EMPTY;

  const byId = new Map(strategies.map((s) => [s.id, s]));

  /* ----------------------- Seguimiento del plan ----------------------- */

  let planSum = 0;
  let planCount = 0;
  let perfectTrades = 0;
  let criticalMisses = 0;
  let pnlWithPlan = 0;
  let pnlWithoutPlan = 0;
  let tradesWithoutPlan = 0;

  const stepStats = new Map<string, StepStat>();

  for (const trade of closed) {
    const adherence = planAdherence(trade);
    if (adherence === null) continue;

    planSum += adherence;
    planCount++;
    if (adherence >= 100) perfectTrades++;

    if (adherence >= PLAN_OK_THRESHOLD) pnlWithPlan += trade.pnl;
    else {
      pnlWithoutPlan += trade.pnl;
      tradesWithoutPlan++;
    }

    const strategy = byId.get(trade.strategyId!);
    if (!strategy) continue;

    const followed = new Set(trade.stepsFollowed);
    let missedCritical = false;

    for (const step of strategy.steps) {
      const entry = stepStats.get(step.id) || {
        id: step.id,
        text: step.text,
        critical: step.critical,
        followed: 0,
        total: 0,
        rate: 0,
      };
      entry.total++;
      if (followed.has(step.id)) entry.followed++;
      else if (step.critical) missedCritical = true;
      stepStats.set(step.id, entry);
    }

    if (missedCritical) criticalMisses++;
  }

  const steps = [...stepStats.values()]
    .map((s) => ({ ...s, rate: s.total ? (s.followed / s.total) * 100 : 0 }))
    .sort((a, b) => a.rate - b.rate);

  /* ------------------------ Límites de riesgo ------------------------ */

  const checks = new Map<string, RiskCheck>();

  const check = (key: string, label: string, limit: string, scope: RiskCheck['scope'], ok: boolean) => {
    const entry = checks.get(key) || { key, label, limit, total: 0, passed: 0, scope };
    entry.total++;
    if (ok) entry.passed++;
    checks.set(key, entry);
  };

  // --- Comprobaciones que se hacen operación a operación ---
  for (const trade of closed) {
    const strategy = byId.get(trade.strategyId!);
    if (!strategy) continue;
    const { risk } = strategy;
    const day = days.get(tradeDay(trade));
    const base = day?.startBalance ?? 0;

    if (risk.maxRiskPerTradePct !== null && trade.riskAmount !== null && base > 0) {
      const allowed = (base * risk.maxRiskPerTradePct) / 100;
      check(
        'riskPct',
        'Riesgo por operación',
        `máx. ${risk.maxRiskPerTradePct} % del balance`,
        'operación',
        trade.riskAmount <= allowed + 0.01
      );
    }

    if (risk.maxRiskPerTradeAmount !== null && trade.riskAmount !== null) {
      check(
        'riskAmount',
        'Riesgo máximo en dinero',
        `máx. ${risk.maxRiskPerTradeAmount}`,
        'operación',
        trade.riskAmount <= risk.maxRiskPerTradeAmount + 0.01
      );
    }

    if (risk.minRiskReward !== null) {
      const rr = plannedRiskReward(trade);
      if (rr !== null) {
        check(
          'riskReward',
          'Objetivo mínimo',
          `al menos ${risk.minRiskReward}R`,
          'operación',
          rr >= risk.minRiskReward - 0.01
        );
      }
    }
  }

  // --- Comprobaciones que se hacen sobre la jornada completa ---
  const tradesByDay = new Map<string, Trade[]>();
  for (const trade of closed) {
    const day = tradeDay(trade);
    const list = tradesByDay.get(day);
    if (list) list.push(trade);
    else tradesByDay.set(day, [trade]);
  }

  for (const [day, dayTrades] of tradesByDay) {
    // Todas las operaciones del día deberían compartir estrategia; se toma la primera.
    const strategy = byId.get(dayTrades[0].strategyId!);
    if (!strategy) continue;
    const { risk } = strategy;
    const stat = days.get(day);

    if (risk.maxTradesPerDay !== null) {
      check(
        'tradesPerDay',
        'Operaciones al día',
        `máx. ${risk.maxTradesPerDay}`,
        'jornada',
        dayTrades.length <= risk.maxTradesPerDay
      );
    }

    if (risk.maxDailyLossPct !== null && stat && stat.startBalance > 0) {
      const floor = -(stat.startBalance * risk.maxDailyLossPct) / 100;
      check(
        'dailyLoss',
        'Pérdida máxima diaria',
        `máx. ${risk.maxDailyLossPct} % del balance`,
        'jornada',
        stat.pnl >= floor - 0.01
      );
    }

    if (risk.maxConsecutiveLosses !== null) {
      // Se incumple si se siguió operando después de encadenar el máximo de pérdidas.
      const ordered = [...dayTrades].sort((a, b) =>
        (a.closedAt || a.openedAt).localeCompare(b.closedAt || b.openedAt)
      );
      let streak = 0;
      let keptGoing = false;
      for (const trade of ordered) {
        if (streak >= risk.maxConsecutiveLosses) {
          keptGoing = true;
          break;
        }
        streak = trade.pnl < 0 ? streak + 1 : 0;
      }
      check(
        'stopAfterLosses',
        'Parar tras varias pérdidas',
        `parar tras ${risk.maxConsecutiveLosses} seguidas`,
        'jornada',
        !keptGoing
      );
    }
  }

  const checkList = [...checks.values()];
  const totalChecks = checkList.reduce((sum, c) => sum + c.total, 0);
  const passedChecks = checkList.reduce((sum, c) => sum + c.passed, 0);

  const planAverage = planCount > 0 ? planSum / planCount : null;
  const riskScore = totalChecks > 0 ? (passedChecks / totalChecks) * 100 : null;

  const parts = [planAverage, riskScore].filter((v): v is number => v !== null);
  const overall = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;

  return {
    tradesWithPlan: planCount,
    planAverage,
    perfectTrades,
    criticalMisses,
    checks: checkList.sort((a, b) => a.passed / a.total - b.passed / b.total),
    riskScore,
    overall,
    steps,
    pnlWithPlan,
    pnlWithoutPlan,
    tradesWithoutPlan,
  };
}

/** Color semántico para un porcentaje de cumplimiento. */
export function gradeClass(value: number | null): string {
  if (value === null) return 'faint';
  if (value >= 85) return 'pos';
  if (value >= 65) return 'warn';
  return 'neg';
}

/* ----------------------- Jornada en vivo ----------------------- */

export interface LimitProximity {
  key: string;
  label: string;
  used: number;
  limit: number;
  /** 0–1+ ; ≥1 significa límite alcanzado o superado. */
  ratio: number;
  breached: boolean;
  detail: string;
}

export interface LiveDayStatus {
  day: string;
  pnl: number;
  trades: number;
  consecutiveLosses: number;
  startBalance: number;
  limits: LimitProximity[];
  warnings: string[];
}

function consecutiveLossesOf(dayTrades: Trade[]): number {
  const ordered = [...dayTrades]
    .filter((t) => t.closedAt)
    .sort((a, b) => (a.closedAt || a.openedAt).localeCompare(b.closedAt || b.openedAt));
  let streak = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (ordered[i].pnl < 0) streak++;
    else break;
  }
  return streak;
}

function startBalanceOf(account: Account | null, trades: Trade[], day: string): number {
  if (!account) return 0;
  const before = trades
    .filter((t) => t.accountId === account.id && t.closedAt && tradeDay(t) < day)
    .reduce((sum, t) => sum + t.pnl, 0);
  return account.initialBalance + before;
}

function mergeRisk(plans: RiskPlan[]): RiskPlan {
  const nums = (key: keyof RiskPlan) =>
    plans.map((p) => p[key]).filter((v): v is number => typeof v === 'number');
  const min = (key: keyof RiskPlan) => {
    const values = nums(key);
    return values.length ? Math.min(...values) : null;
  };
  return {
    maxRiskPerTradePct: min('maxRiskPerTradePct'),
    maxRiskPerTradeAmount: min('maxRiskPerTradeAmount'),
    minRiskReward: null as number | null,
    maxTradesPerDay: min('maxTradesPerDay'),
    maxDailyLossPct: min('maxDailyLossPct'),
    maxConsecutiveLosses: min('maxConsecutiveLosses'),
  };
}

/**
 * Foto de la jornada: resultado, operaciones, racha de pérdidas y cercanía
 * a los límites diarios de las estrategias usadas hoy (y la de por defecto).
 */
export function liveDayStatus(
  trades: Trade[],
  strategies: Strategy[],
  account: Account | null,
  day = todayKey()
): LiveDayStatus {
  const scoped = account ? trades.filter((t) => t.accountId === account.id && !t.backtestId) : trades.filter((t) => !t.backtestId);
  const dayTrades = scoped.filter((t) => tradeDay(t) === day || (!t.closedAt && t.openedAt.slice(0, 10) === day));
  const closedToday = dayTrades.filter((t) => t.closedAt);
  const pnl = closedToday.reduce((sum, t) => sum + t.pnl, 0);
  const consecutiveLosses = consecutiveLossesOf(closedToday);
  const startBalance = startBalanceOf(account, scoped, day);

  const strategyIds = new Set<string>();
  if (account?.strategyId) strategyIds.add(account.strategyId);
  for (const trade of dayTrades) if (trade.strategyId) strategyIds.add(trade.strategyId);
  const plans = strategies.filter((s) => strategyIds.has(s.id)).map((s) => s.risk);
  const risk = mergeRisk(plans);

  const limits: LimitProximity[] = [];
  const warnings: string[] = [];

  if (risk.maxTradesPerDay !== null) {
    const used = dayTrades.length;
    const ratio = risk.maxTradesPerDay > 0 ? used / risk.maxTradesPerDay : 0;
    const breached = used >= risk.maxTradesPerDay;
    limits.push({
      key: 'tradesPerDay',
      label: 'Operaciones hoy',
      used,
      limit: risk.maxTradesPerDay,
      ratio,
      breached,
      detail: `${used} / ${risk.maxTradesPerDay}`,
    });
    if (breached) warnings.push(`Ya llevas ${used} operaciones hoy (máximo ${risk.maxTradesPerDay}).`);
  }

  if (risk.maxDailyLossPct !== null && startBalance > 0) {
    const lossPct = pnl < 0 ? (-pnl / startBalance) * 100 : 0;
    const ratio = risk.maxDailyLossPct > 0 ? lossPct / risk.maxDailyLossPct : 0;
    const breached = lossPct >= risk.maxDailyLossPct - 0.001;
    limits.push({
      key: 'dailyLoss',
      label: 'Pérdida diaria',
      used: lossPct,
      limit: risk.maxDailyLossPct,
      ratio,
      breached,
      detail: `${lossPct.toFixed(2).replace('.', ',')} % / ${risk.maxDailyLossPct} %`,
    });
    if (breached) warnings.push(`La pérdida de hoy ya alcanza el ${risk.maxDailyLossPct} % del balance.`);
  }

  if (risk.maxConsecutiveLosses !== null) {
    const used = consecutiveLosses;
    const ratio = risk.maxConsecutiveLosses > 0 ? used / risk.maxConsecutiveLosses : 0;
    const breached = used >= risk.maxConsecutiveLosses;
    limits.push({
      key: 'consecutiveLosses',
      label: 'Pérdidas seguidas',
      used,
      limit: risk.maxConsecutiveLosses,
      ratio,
      breached,
      detail: `${used} / ${risk.maxConsecutiveLosses}`,
    });
    if (breached) warnings.push(`Llevas ${used} pérdidas seguidas: el plan pide parar.`);
  }

  if (account && hasFundedRules(account)) {
    const funded = fundedStatus(account, scoped, day);
    const currency = account.currency;
    if (funded.dailyLossLimit !== null && funded.dailyLossLimit > 0) {
      const used = funded.dailyPnl < 0 ? -funded.dailyPnl : 0;
      const ratio = used / funded.dailyLossLimit;
      const breached = funded.breached.includes('dailyLossLimit');
      limits.push({
        key: 'fundedDailyLoss',
        label: 'Pérdida diaria de la cuenta',
        used,
        limit: funded.dailyLossLimit,
        ratio,
        breached,
        detail: `${money(used, currency, 0)} / ${money(funded.dailyLossLimit, currency, 0)}`,
      });
      if (breached) warnings.push(`Has alcanzado la pérdida diaria de ${money(funded.dailyLossLimit, currency)} de esta cuenta.`);
    }
    if (funded.maxDrawdown !== null && funded.maxDrawdown > 0) {
      const used = funded.drawdown;
      const ratio = used / funded.maxDrawdown;
      const breached = funded.breached.includes('maxDrawdown');
      const mode = funded.drawdownMode === 'trailing' ? 'trailing' : 'estática';
      limits.push({
        key: 'fundedDrawdown',
        label: `Pérdida máxima (${mode})`,
        used,
        limit: funded.maxDrawdown,
        ratio,
        breached,
        detail: `${money(used, currency, 0)} / ${money(funded.maxDrawdown, currency, 0)}`,
      });
      if (breached) {
        warnings.push(
          funded.drawdownMode === 'trailing'
            ? `El drawdown trailing ha llegado al máximo de ${money(funded.maxDrawdown, currency)}.`
            : `La pérdida desde el capital inicial ha llegado al máximo de ${money(funded.maxDrawdown, currency)}.`
        );
      }
    }
    if (funded.minDays !== null && funded.minDays > 0) {
      const used = funded.tradingDays;
      const ratio = used / funded.minDays;
      limits.push({
        key: 'fundedMinDays',
        label: 'Días mínimos',
        used,
        limit: funded.minDays,
        ratio: Math.min(1, ratio),
        breached: false,
        detail: `${used} / ${funded.minDays}`,
      });
    }
  }

  return {
    day,
    pnl,
    trades: dayTrades.length,
    consecutiveLosses,
    startBalance,
    limits,
    warnings,
  };
}

export interface SaveLimitWarning {
  key: string;
  message: string;
}

/**
 * Avisos al guardar una operación que, sumada a lo ya hecho hoy, incumple
 * un límite diario o por operación. No bloquean: piden confirmación.
 */
export function warningsForSave(
  draft: Pick<Trade, 'accountId' | 'strategyId' | 'riskAmount' | 'closedAt' | 'openedAt' | 'pnl' | 'id'> & { id?: string },
  existing: Trade[],
  strategies: Strategy[],
  account: Account | null
): SaveLimitWarning[] {
  const day = (draft.closedAt || draft.openedAt).slice(0, 10);
  const others = existing.filter((t) => t.id !== draft.id);
  const strategy = strategies.find((s) => s.id === draft.strategyId) ?? strategies.find((s) => s.id === account?.strategyId) ?? null;
  const status = liveDayStatus(
    [
      ...others,
      {
        ...(draft as Trade),
        id: draft.id ?? '__draft__',
        closedAt: draft.closedAt,
        pnl: draft.closedAt ? draft.pnl : 0,
      } as Trade,
    ],
    strategies,
    account,
    day
  );

  const out: SaveLimitWarning[] = [];
  const risk = strategy?.risk;

  if (risk?.maxRiskPerTradePct !== null && risk?.maxRiskPerTradePct !== undefined && draft.riskAmount !== null && status.startBalance > 0) {
    const allowed = (status.startBalance * risk.maxRiskPerTradePct) / 100;
    if (draft.riskAmount > allowed + 0.01) {
      out.push({
        key: 'riskPct',
        message: `El riesgo de esta operación supera el ${risk.maxRiskPerTradePct} % del balance del día.`,
      });
    }
  }
  if (risk?.maxRiskPerTradeAmount !== null && risk?.maxRiskPerTradeAmount !== undefined && draft.riskAmount !== null) {
    if (draft.riskAmount > risk.maxRiskPerTradeAmount + 0.01) {
      out.push({
        key: 'riskAmount',
        message: `El riesgo supera el máximo de ${risk.maxRiskPerTradeAmount} por operación.`,
      });
    }
  }

  for (const limit of status.limits) {
    if (!limit.breached) continue;
    if (limit.key === 'tradesPerDay') {
      out.push({ key: limit.key, message: `Con esta operación superas el máximo de ${limit.limit} operaciones al día.` });
    } else if (limit.key === 'dailyLoss' && draft.closedAt) {
      out.push({ key: limit.key, message: `Con esta operación la pérdida del día alcanza el límite del ${limit.limit} %.` });
    } else if (limit.key === 'consecutiveLosses' && draft.closedAt && draft.pnl < 0) {
      out.push({
        key: limit.key,
        message: `Esta pérdida deja ${limit.used} seguidas; el plan pide parar tras ${limit.limit}.`,
      });
    } else if (limit.key === 'fundedDailyLoss' && draft.closedAt) {
      out.push({
        key: limit.key,
        message: `Con esta operación se alcanza la pérdida diaria de la cuenta (${limit.detail}).`,
      });
    } else if (limit.key === 'fundedDrawdown' && draft.closedAt) {
      out.push({
        key: limit.key,
        message: `Con esta operación se alcanza la pérdida máxima de la cuenta (${limit.detail}).`,
      });
    }
  }

  // Si el límite de racha ya estaba alcanzado antes de esta operación, también se avisa.
  if (risk?.maxConsecutiveLosses !== null && risk?.maxConsecutiveLosses !== undefined) {
    const before = liveDayStatus(others, strategies, account, day);
    if (before.consecutiveLosses >= risk.maxConsecutiveLosses) {
      out.push({
        key: 'stopAfterLosses',
        message: `Ya habías encadenado ${before.consecutiveLosses} pérdidas: el plan pide no seguir operando hoy.`,
      });
    }
  }

  const seen = new Set<string>();
  return out.filter((w) => (seen.has(w.key) ? false : (seen.add(w.key), true)));
}
