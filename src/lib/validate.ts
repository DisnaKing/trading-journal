/** Avisos sobre datos de una operacion que no cuadran. Texto en espanol. */
export interface TradeCheck {
  direction: 'long' | 'short';
  entryPrice: number | null;
  exitPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: string;
  closedAt: string | null;
  stillOpen: boolean;
}

const has = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** True si el cierre es anterior a la apertura (impide guardar). */
export function closesBeforeOpening(t: Pick<TradeCheck, 'openedAt' | 'closedAt' | 'stillOpen'>): boolean {
  return !t.stillOpen && !!t.openedAt && !!t.closedAt && t.closedAt < t.openedAt;
}

export function tradeWarnings(t: TradeCheck): string[] {
  const out: string[] = [];
  if (has(t.entryPrice)) {
    const long = t.direction === 'long';
    const action = long ? 'una compra' : 'una venta';
    const below = long ? 'por debajo' : 'por encima';
    const rel = (price: number) =>
      price === t.entryPrice ? 'igual que' : price > t.entryPrice! ? 'por encima de' : 'por debajo de';
    if (has(t.stopLoss) && (long ? t.stopLoss >= t.entryPrice : t.stopLoss <= t.entryPrice)) {
      out.push(`El stop está ${rel(t.stopLoss)} la entrada, y en ${action} debería estar ${below}.`);
    }
    if (has(t.takeProfit) && (long ? t.takeProfit <= t.entryPrice : t.takeProfit >= t.entryPrice)) {
      out.push(
        `El objetivo está ${rel(t.takeProfit)} la entrada, y en ${action} debería estar ${long ? 'por encima' : 'por debajo'}.`
      );
    }
  }
  if (closesBeforeOpening(t)) {
    out.push('La fecha de cierre es anterior a la de apertura: corrígela para poder guardar.');
  }
  return out;
}
