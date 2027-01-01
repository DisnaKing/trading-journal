import type { Instrument, PnlMode, Trade } from '../types';

/* Catálogo de instrumentos: el multiplicador que convierte puntos o pips
   en dinero. Sin él, 10 puntos de NQ parecerían 10 $ en vez de 200 $. */

export const DEFAULT_INSTRUMENTS: Omit<Instrument, 'id'>[] = [
  future('NQ', 'Nasdaq 100 E-mini', 0.25, 20, ['NQ1!', 'NQ1', 'CME_MINI:NQ1!', 'CME:NQ']),
  future('MNQ', 'Micro Nasdaq 100', 0.25, 2, ['MNQ1!', 'MNQ1', 'CME_MINI:MNQ1!']),
  future('ES', 'S&P 500 E-mini', 0.25, 50, ['ES1!', 'ES1', 'CME_MINI:ES1!', 'CME:ES']),
  future('MES', 'Micro S&P 500', 0.25, 5, ['MES1!', 'MES1', 'CME_MINI:MES1!']),
  forex('EURUSD', 'Euro / Dólar', 0.00001, 100_000, 'fixed', ['EUR/USD', 'FX:EURUSD']),
  forex('GBPUSD', 'Libra / Dólar', 0.00001, 100_000, 'fixed', ['GBP/USD', 'FX:GBPUSD']),
  forex('AUDUSD', 'Dólar australiano / Dólar', 0.00001, 100_000, 'fixed', ['AUD/USD', 'FX:AUDUSD']),
  forex('NZDUSD', 'Dólar neozelandés / Dólar', 0.00001, 100_000, 'fixed', ['NZD/USD', 'FX:NZDUSD']),
  forex('USDCAD', 'Dólar / Dólar canadiense', 0.00001, 100_000, 'divide-by-price', ['USD/CAD', 'FX:USDCAD']),
  forex('USDCHF', 'Dólar / Franco suizo', 0.00001, 100_000, 'divide-by-price', ['USD/CHF', 'FX:USDCHF']),
  forex('USDJPY', 'Dólar / Yen', 0.001, 100_000, 'divide-by-price', ['USD/JPY', 'FX:USDJPY']),
  forex('EURJPY', 'Euro / Yen', 0.001, 100_000, 'divide-by-price', ['EUR/JPY', 'FX:EURJPY']),
  forex('GBPJPY', 'Libra / Yen', 0.001, 100_000, 'divide-by-price', ['GBP/JPY', 'FX:GBPJPY']),
  forex('EURGBP', 'Euro / Libra', 0.00001, 100_000, 'fixed', ['EUR/GBP', 'FX:EURGBP']),
  {
    symbol: 'XAUUSD',
    name: 'Oro / Dólar',
    kind: 'metal',
    tickSize: 0.01,
    pointValue: 100,
    pnlMode: 'fixed',
    quantityUnit: 'lotes',
    aliases: ['XAU/USD', 'GOLD', 'FX:XAUUSD'],
  },
];

function future(
  symbol: string,
  name: string,
  tickSize: number,
  pointValue: number,
  aliases: string[]
): Omit<Instrument, 'id'> {
  return { symbol, name, kind: 'future', tickSize, pointValue, pnlMode: 'fixed', quantityUnit: 'contratos', aliases };
}

function forex(
  symbol: string,
  name: string,
  tickSize: number,
  pointValue: number,
  pnlMode: PnlMode,
  aliases: string[]
): Omit<Instrument, 'id'> {
  return { symbol, name, kind: 'forex', tickSize, pointValue, pnlMode, quantityUnit: 'lotes', aliases };
}

/** Quita prefijo de exchange, vencimiento continuo y signos para cruzar NQ1! con NQ. */
export function canonicalSymbol(raw: string): string {
  let s = raw.trim().toUpperCase();
  const colon = s.lastIndexOf(':');
  if (colon >= 0) s = s.slice(colon + 1);
  s = s.replace(/!.*$/, '');
  s = s.replace(/[^A-Z0-9]/g, '');
  // NQ1 / MES1: el contrato continuo de TradingView. No recortar USDJPY.
  const continuous = s.match(/^([A-Z]{1,4})(\d)$/);
  if (continuous && !/[A-Z]{6}/.test(s)) s = continuous[1];
  return s;
}

export function findInstrument(instruments: Instrument[], symbol: string): Instrument | null {
  if (!symbol.trim()) return null;
  const raw = symbol.trim().toUpperCase();
  const canon = canonicalSymbol(symbol);
  for (const inst of instruments) {
    if (inst.symbol.toUpperCase() === raw || canonicalSymbol(inst.symbol) === canon) return inst;
    if (inst.aliases.some((a) => a.toUpperCase() === raw || canonicalSymbol(a) === canon)) return inst;
  }
  return null;
}

/**
 * Multiplicador efectivo: dinero por 1.0 de precio y 1 de cantidad.
 * En pares cotizados en la divisa base (USDJPY) se divide por el precio.
 */
export function effectiveMultiplier(instrument: Instrument | null, price: number | null | undefined): number {
  if (!instrument) return 1;
  const value = instrument.pointValue;
  if (!Number.isFinite(value) || value <= 0) return 1;
  if (instrument.pnlMode === 'divide-by-price') {
    if (!price || !Number.isFinite(price) || price === 0) return value;
    return value / Math.abs(price);
  }
  return value;
}

export function multiplierForTrade(
  instruments: Instrument[],
  trade: Pick<Trade, 'symbol' | 'entryPrice' | 'exitPrice'>,
  price?: number | null
): number {
  const inst = findInstrument(instruments, trade.symbol);
  const px = price ?? trade.exitPrice ?? trade.entryPrice;
  return effectiveMultiplier(inst, px);
}

export function defaultInstruments(uid: (prefix?: string) => string): Instrument[] {
  return DEFAULT_INSTRUMENTS.map((item) => ({ ...item, id: uid('ins'), aliases: [...item.aliases] }));
}

/**
 * Tamaño de 1 lote en unidades del subyacente. En forex el catálogo guarda
 * `pointValue` = unidades por lote (EURUSD: 100000). En oro, onzas por lote.
 * En futuros la cantidad ya va en contratos.
 */
export function lotSizeOf(instrument: Instrument | null): number {
  if (!instrument) return 1;
  if (instrument.kind === 'future' || instrument.kind === 'other') return 1;
  return instrument.pointValue > 1 ? instrument.pointValue : 1;
}

/**
 * Pasa una cantidad del CSV a la unidad del catálogo (lotes o contratos).
 * TradingView Paper Trading exporta forex en unidades (4444, 101692).
 * `auto`: si es forex/metal y la cantidad es ≥ 10, se interpreta como unidades.
 */
export function toCatalogQuantity(
  instrument: Instrument | null,
  rawQuantity: number,
  mode: 'auto' | 'units' | 'catalog' = 'auto'
): number {
  if (!Number.isFinite(rawQuantity)) return rawQuantity;
  if (!instrument || instrument.kind === 'future' || instrument.kind === 'other') return rawQuantity;
  const lot = lotSizeOf(instrument);
  if (mode === 'catalog') return rawQuantity;
  if (mode === 'units' || (mode === 'auto' && rawQuantity >= 10 && lot > 1)) {
    return rawQuantity / lot;
  }
  return rawQuantity;
}

/** Símbolo de catálogo: FX_IDC:EURUSD y OANDA:EURUSD → EURUSD. */
export function catalogSymbol(raw: string, instruments: Instrument[]): string {
  const found = findInstrument(instruments, raw);
  return found ? found.symbol : canonicalSymbol(raw) || raw.trim().toUpperCase();
}
