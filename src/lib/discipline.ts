import type { Strategy, Trade } from '../types';
import { type DayStat, closedTrades, tradeDay } from './calc';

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
