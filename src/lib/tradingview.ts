import type { Currency, Direction, Instrument, Trade } from '../types';
import {
  finishTrade,
  groupExecutions,
  parseCsv,
  parseCsvTime,
  tradeFingerprint,
  type MappedExecution,
  type ParsedCsv,
  type ProposedTrade,
} from './csv';
import { catalogSymbol, findInstrument, toCatalogQuantity } from './instruments';

/* Presets bloqueados con exportaciones reales de TradingView Paper Trading
   (cuenta en EUR, forex en unidades, símbolos con prefijo FX_IDC: / OANDA:). */

export type TradingViewFormat = 'order-history' | 'trade-list' | 'balance-history' | 'account-log' | 'unknown';

export interface BalanceClose {
  time: string;
  symbol: string;
  direction: Direction;
  quantityUnits: number;
  exitPrice: number;
  entryPrice: number;
  pnl: number;
  currency: string;
  rate: number | null;
}

export interface TradingViewImportResult {
  format: TradingViewFormat;
  trades: ProposedTrade[];
  skipped: { index: number; reason: string }[];
  warnings: string[];
  /** Moneda en la que están los PnL de la vista previa. */
  pnlCurrency: Currency;
}

const ORDER_HEADERS = ['symbol', 'side', 'quantity', 'fill price', 'status', 'closing time'];
const TRADE_HEADERS = ['symbol', 'trade number', 'type', 'date and time', 'price', 'size (qty)'];
const BALANCE_HEADERS = ['balance before', 'balance after', 'realized pnl (value)', 'action'];
const LOG_HEADERS = ['time', 'text'];

function headerSet(headers: string[]): Set<string> {
  return new Set(headers.map((h) => h.trim().toLowerCase()));
}

function hasAll(set: Set<string>, needed: string[]): boolean {
  return needed.every((h) => set.has(h));
}

export function detectTradingViewFormat(headers: string[]): TradingViewFormat {
  const set = headerSet(headers);
  if (hasAll(set, TRADE_HEADERS) || (set.has('trade number') && set.has('type') && set.has('size (qty)'))) {
    return 'trade-list';
  }
  if (hasAll(set, ORDER_HEADERS) || (set.has('fill price') && set.has('status') && set.has('closing time'))) {
    return 'order-history';
  }
  if (hasAll(set, BALANCE_HEADERS) || (set.has('realized pnl (value)') && set.has('action'))) {
    return 'balance-history';
  }
  if (hasAll(set, LOG_HEADERS) && set.size <= 3) return 'account-log';
  return 'unknown';
}

function num(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(String(raw).trim().replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function col(row: Record<string, string>, name: string): string {
  const key = Object.keys(row).find((k) => k.trim().toLowerCase() === name.toLowerCase());
  return key ? row[key] : '';
}

export function parseBalanceHistory(parsed: ParsedCsv): BalanceClose[] {
  const out: BalanceClose[] = [];
  for (const row of parsed.rows) {
    const action = col(row, 'Action');
    const m = action.match(
      /Close (short|long) position for symbol (\S+) at price ([\d.]+) for ([\d.]+) units\.\s*Position AVG Price was ([\d.]+)/i
    );
    if (!m) continue;
    const time = parseCsvTime(col(row, 'Time'));
    const pnl = num(col(row, 'Realized PnL (value)'));
    const rateMatch = action.match(/rate:\s*([\d.]+)/i);
    if (!time || pnl === null) continue;
    out.push({
      time,
      symbol: m[2],
      direction: m[1].toLowerCase() === 'short' ? 'short' : 'long',
      quantityUnits: Number(m[4]),
      exitPrice: Number(m[3]),
      entryPrice: Number(m[5]),
      pnl,
      currency: col(row, 'Realized PnL (currency)') || 'EUR',
      rate: rateMatch ? Number(rateMatch[1]) : null,
    });
  }
  return out;
}

function reconcileWithBalance(
  trades: ProposedTrade[],
  closes: BalanceClose[],
  instruments: Instrument[],
  accountCurrency: Currency
): { trades: ProposedTrade[]; warnings: string[] } {
  const warnings: string[] = [];
  const used = new Set<number>();
  const next = trades.map((trade) => {
    const idx = closes.findIndex((c, i) => {
      if (used.has(i)) return false;
      if (catalogSymbol(c.symbol, instruments) !== trade.symbol) return false;
      if (c.direction !== trade.direction) return false;
      if (c.time !== (trade.closedAt ?? '')) return false;
      const lots = toCatalogQuantity(findInstrument(instruments, trade.symbol), c.quantityUnits, 'units');
      return Math.abs(lots - trade.quantity) < 1e-8 && Math.abs(c.exitPrice - (trade.exitPrice ?? NaN)) < 1e-6;
    });
    if (idx < 0) return trade;
    used.add(idx);
    const close = closes[idx];
    if (close.currency && close.currency !== accountCurrency) {
      warnings.push(
        `El PnL realizado viene en ${close.currency} y la cuenta está en ${accountCurrency}: se guarda el valor del fichero.`
      );
    }
    return {
      ...trade,
      pnl: Number(close.pnl.toFixed(2)),
      pnlManual: true,
    };
  });
  if (closes.length && used.size === 0) {
    warnings.push('El historial de balance no coincidió con ninguna operación importada.');
  }
  return { trades: next, warnings };
}

function importOrderHistory(
  parsed: ParsedCsv,
  instruments: Instrument[],
  existing: Trade[]
): { trades: ProposedTrade[]; skipped: { index: number; reason: string }[] } {
  const skipped: { index: number; reason: string }[] = [];
  const executions: MappedExecution[] = [];
  parsed.rows.forEach((row, index) => {
    const status = col(row, 'Status');
    if (status.trim().toLowerCase() !== 'filled') {
      skipped.push({ index, reason: `Estado "${status || 'vacío'}"` });
      return;
    }
    const symbol = col(row, 'Symbol');
    const sideRaw = col(row, 'Side').trim().toLowerCase();
    const side = sideRaw === 'buy' || sideRaw === 'sell' ? sideRaw : null;
    const quantity = num(col(row, 'Quantity'));
    const price = num(col(row, 'Fill price'));
    const time = parseCsvTime(col(row, 'Closing time') || col(row, 'Placing time'));
    if (!symbol || !side || !quantity || price === null || !time) {
      skipped.push({ index, reason: 'Faltan símbolo, lado, cantidad, fill u hora de cierre' });
      return;
    }
    executions.push({
      index,
      symbol,
      side: side as 'buy' | 'sell',
      quantity,
      price,
      time,
      commission: Math.abs(num(col(row, 'Commission')) ?? 0),
      orderId: null,
      status,
      stopLoss: null,
      takeProfit: null,
    });
  });
  executions.sort((a, b) => a.time.localeCompare(b.time) || a.index - b.index);
  const grouped = groupExecutions(executions);
  const trades = grouped.map((g) => {
    const quantity = g.lots.reduce((s, l) => s + l.qty, 0);
    const entryPrice = g.lots.reduce((s, l) => s + l.price * l.qty, 0) / quantity;
    const fullyClosed = g.exitQty >= quantity - 1e-10;
    const exitPrice = fullyClosed && g.exitQty > 0 ? g.exitNotional / g.exitQty : null;
    const symbol = catalogSymbol(g.symbol, instruments);
    const lots = toCatalogQuantity(findInstrument(instruments, symbol), quantity, 'units');
    const importKey = `tv:${tradeFingerprint({
      symbol,
      direction: g.direction,
      openedAt: g.openedAt,
      closedAt: fullyClosed ? g.closedAt : null,
      quantity: lots,
      entryPrice,
      exitPrice,
    })}`;
    return finishTrade(
      {
        symbol: g.symbol,
        direction: g.direction,
        quantity,
        entryPrice,
        exitPrice,
        openedAt: g.openedAt,
        closedAt: fullyClosed ? g.closedAt : null,
        fees: g.fees,
        stopLoss: null,
        takeProfit: null,
        importKey,
      },
      instruments,
      existing,
      'units'
    );
  });
  return { trades, skipped };
}

function parseTradeType(raw: string): { role: 'entry' | 'exit'; direction: Direction } | null {
  const s = raw.trim().toLowerCase();
  const entry = s.startsWith('entry');
  const exit = s.startsWith('exit');
  if (!entry && !exit) return null;
  const direction: Direction = s.includes('short') ? 'short' : 'long';
  return { role: entry ? 'entry' : 'exit', direction };
}

function importTradeList(
  parsed: ParsedCsv,
  instruments: Instrument[],
  existing: Trade[],
  accountCurrency: Currency
): { trades: ProposedTrade[]; skipped: { index: number; reason: string }[]; warnings: string[] } {
  const skipped: { index: number; reason: string }[] = [];
  const warnings: string[] = [];
  const groups = new Map<string, { entry?: Record<string, string>; exit?: Record<string, string>; index: number }>();

  parsed.rows.forEach((row, index) => {
    const tradeNo = col(row, 'Trade number') || col(row, 'Trade Number');
    const parsedType = parseTradeType(col(row, 'Type'));
    if (!tradeNo || !parsedType) {
      skipped.push({ index, reason: 'Falta Trade number o Type Entry/Exit' });
      return;
    }
    const key = `${col(row, 'Symbol')}#${tradeNo}`;
    const group = groups.get(key) ?? { index };
    if (parsedType.role === 'entry') group.entry = row;
    else group.exit = row;
    groups.set(key, group);
  });

  const pnlHeader = parsed.headers.find((h) => /^net pnl/i.test(h.trim())) ?? '';
  const feeHeader = parsed.headers.find((h) => /^commission/i.test(h.trim())) ?? '';
  const pnlCurrency = pnlHeader.match(/net pnl\s+([A-Z]{3})/i)?.[1]?.toUpperCase() ?? null;
  if (pnlCurrency && pnlCurrency !== accountCurrency) {
    warnings.push(`El listado trae el resultado en ${pnlCurrency} y la cuenta está en ${accountCurrency}.`);
  }

  const trades: ProposedTrade[] = [];
  for (const group of groups.values()) {
    const entry = group.entry;
    const exit = group.exit;
    const base = entry ?? exit;
    if (!base) continue;
    const parsedType = parseTradeType(col(base, 'Type'));
    const symbol = col(base, 'Symbol');
    const quantity = num(col(base, 'Size (qty)'));
    const entryPrice = entry ? num(col(entry, 'Price')) : null;
    const exitPrice = exit ? num(col(exit, 'Price')) : null;
    const openedAt = entry ? parseCsvTime(col(entry, 'Date and time')) : exit ? parseCsvTime(col(exit, 'Date and time')) : null;
    const closedAt = exit ? parseCsvTime(col(exit, 'Date and time')) : null;
    if (!parsedType || !symbol || !quantity || entryPrice === null || !openedAt) {
      skipped.push({ index: group.index, reason: 'Operación incompleta en el listado' });
      continue;
    }
    const orderIds = [entry && col(entry, 'Order ID'), exit && col(exit, 'Order ID')].filter(Boolean);
    const canon = catalogSymbol(symbol, instruments);
    const lots = toCatalogQuantity(findInstrument(instruments, canon), quantity, 'units');
    const importKey = orderIds.length
      ? `tv:${canon}:${orderIds.join(',')}`
      : `tv:${tradeFingerprint({
          symbol: canon,
          direction: parsedType.direction,
          openedAt,
          closedAt,
          quantity: lots,
          entryPrice,
          exitPrice,
        })}`;
    const pnl = pnlHeader ? num(col(base, pnlHeader)) : null;
    trades.push(
      finishTrade(
        {
          symbol,
          direction: parsedType.direction,
          quantity,
          entryPrice,
          exitPrice,
          openedAt,
          closedAt: exitPrice !== null ? closedAt : null,
          fees: Math.abs((feeHeader ? num(col(base, feeHeader)) : 0) ?? 0),
          pnl,
          stopLoss: null,
          takeProfit: null,
          importKey,
        },
        instruments,
        existing,
        'units'
      )
    );
  }

  trades.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  return { trades, skipped, warnings };
}

export function importTradingViewCsv(opts: {
  mainText: string;
  balanceText?: string | null;
  instruments: Instrument[];
  existing: Trade[];
  accountCurrency: Currency;
}): TradingViewImportResult {
  const parsed = parseCsv(opts.mainText);
  const format = detectTradingViewFormat(parsed.headers);
  const warnings: string[] = [];

  if (format === 'account-log') {
    return {
      format,
      trades: [],
      skipped: [],
      warnings: [
        'Este fichero es el registro de cuenta (Time, Text). No se importa solo: usa el historial de órdenes o el listado de operaciones.',
      ],
      pnlCurrency: opts.accountCurrency,
    };
  }
  if (format === 'balance-history') {
    return {
      format,
      trades: [],
      skipped: [],
      warnings: [
        'El historial de balance sirve para cuadrar el PnL en EUR. Cárgalo junto al historial de órdenes o al listado de operaciones.',
      ],
      pnlCurrency: opts.accountCurrency,
    };
  }
  if (format === 'unknown') {
    return {
      format,
      trades: [],
      skipped: [],
      warnings: ['No se reconoce un formato de TradingView en los encabezados.'],
      pnlCurrency: opts.accountCurrency,
    };
  }

  let trades: ProposedTrade[] = [];
  let skipped: { index: number; reason: string }[] = [];
  if (format === 'order-history') {
    const result = importOrderHistory(parsed, opts.instruments, opts.existing);
    trades = result.trades;
    skipped = result.skipped;
    if (!opts.balanceText && opts.accountCurrency !== 'USD') {
      warnings.push(
        'Sin historial de balance, el resultado de forex se calcula en la divisa de cotización (USD). Añade el balance o usa el listado de operaciones para guardar el PnL en la moneda de la cuenta.'
      );
    }
  } else {
    const result = importTradeList(parsed, opts.instruments, opts.existing, opts.accountCurrency);
    trades = result.trades;
    skipped = result.skipped;
    warnings.push(...result.warnings);
  }

  if (opts.balanceText) {
    const balance = parseCsv(opts.balanceText);
    if (detectTradingViewFormat(balance.headers) !== 'balance-history') {
      warnings.push('El segundo fichero no parece un historial de balance de TradingView.');
    } else {
      const reconciled = reconcileWithBalance(
        trades,
        parseBalanceHistory(balance),
        opts.instruments,
        opts.accountCurrency
      );
      trades = reconciled.trades;
      warnings.push(...reconciled.warnings);
    }
  }

  const reconciled = Boolean(opts.balanceText) && format === 'order-history';
  const pnlCurrency: Currency =
    format === 'trade-list' || reconciled ? opts.accountCurrency : format === 'order-history' ? 'USD' : opts.accountCurrency;

  return { format, trades, skipped, warnings, pnlCurrency };
}

export const TRADINGVIEW_ORDER_HISTORY_COLUMNS = {
  symbol: 'Symbol',
  side: 'Side',
  quantity: 'Quantity',
  fillPrice: 'Fill price',
  status: 'Status',
  commission: 'Commission',
  time: 'Placing time',
  closeTime: 'Closing time',
} as const;
