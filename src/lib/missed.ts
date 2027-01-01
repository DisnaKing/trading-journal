import type { MissedTrade } from '../types';

export interface MissedStrategyStat {
  key: string;
  count: number;
  hits: number;
  stops: number;
  unknown: number;
  avgR: number | null;
  /** R hipotética acumulada de las que tienen dato. */
  totalR: number;
}

function estimatedR(missed: MissedTrade): number | null {
  if (missed.hypotheticalR !== null && Number.isFinite(missed.hypotheticalR)) return missed.hypotheticalR;
  if (missed.outcome === 'objetivo' && missed.entryPrice && missed.stopLoss && missed.takeProfit) {
    const risk = Math.abs(missed.entryPrice - missed.stopLoss);
    if (risk <= 0) return null;
    return Math.abs(missed.takeProfit - missed.entryPrice) / risk;
  }
  if (missed.outcome === 'stop') return -1;
  return null;
}

/** Análisis de setups no tomados, agrupados por estrategia. */
export function missedByStrategy(missed: MissedTrade[]): MissedStrategyStat[] {
  const map = new Map<string, { count: number; hits: number; stops: number; unknown: number; rSum: number; rCount: number }>();
  for (const item of missed) {
    const key = item.strategy || 'Sin estrategia';
    const entry = map.get(key) || { count: 0, hits: 0, stops: 0, unknown: 0, rSum: 0, rCount: 0 };
    entry.count++;
    if (item.outcome === 'objetivo') entry.hits++;
    else if (item.outcome === 'stop') entry.stops++;
    else entry.unknown++;
    const r = estimatedR(item);
    if (r !== null) {
      entry.rSum += r;
      entry.rCount++;
    }
    map.set(key, entry);
  }
  return [...map.entries()]
    .map(([key, value]) => ({
      key,
      count: value.count,
      hits: value.hits,
      stops: value.stops,
      unknown: value.unknown,
      avgR: value.rCount ? value.rSum / value.rCount : null,
      totalR: value.rSum,
    }))
    .sort((a, b) => b.count - a.count);
}

export { estimatedR };
