import type { CsvField, CsvImportMode, CsvMapping, Direction, Instrument, Trade } from '../types';
import { computePnl, computeRisk } from './calc';
import { catalogSymbol, findInstrument, multiplierForTrade, toCatalogQuantity } from './instruments';

/* Importación de CSV: parseo, mapeo de columnas, agrupación de ejecuciones
   en operaciones y detección de duplicados. El preset de TradingView no
   fija nombres de columna: la documentación oficial no los publica y
   cambian según el broker y el idioma de la cuenta. */

export const CSV_FIELDS: { key: CsvField; label: string; hint: string }[] = [
  { key: 'symbol', label: 'Símbolo', hint: 'Instrumento de la fila' },
  { key: 'side', label: 'Lado / dirección', hint: 'Compra/venta o largo/corto' },
  { key: 'quantity', label: 'Cantidad', hint: 'Contratos o lotes' },
  { key: 'price', label: 'Precio', hint: 'Precio de la ejecución' },
  { key: 'fillPrice', label: 'Precio de fill', hint: 'Si el CSV distingue fill y precio' },
  { key: 'entryPrice', label: 'Precio de entrada', hint: 'Modo operaciones ya cerradas' },
  { key: 'exitPrice', label: 'Precio de salida', hint: 'Modo operaciones ya cerradas' },
  { key: 'status', label: 'Estado', hint: 'Para filtrar solo las ejecutadas' },
  { key: 'commission', label: 'Comisión', hint: 'Comisión de la fila' },
  { key: 'time', label: 'Hora / apertura', hint: 'Hora de la ejecución o de apertura' },
  { key: 'closeTime', label: 'Hora de cierre', hint: 'Si el CSV trae el cierre aparte' },
  { key: 'orderId', label: 'Id de orden', hint: 'Ayuda a detectar duplicados' },
  { key: 'pnl', label: 'Resultado', hint: 'Si el CSV ya trae el PnL' },
  { key: 'stopLoss', label: 'Stop', hint: 'Opcional' },
  { key: 'takeProfit', label: 'Objetivo', hint: 'Opcional' },
];

/** Alias habituales (inglés y español) para sugerir un mapeo. No son un formato oficial. */
const ALIASES: Record<CsvField, string[]> = {
  symbol: ['symbol', 'símbolo', 'simbolo', 'ticker', 'instrument', 'instrumento', 'asset'],
  side: ['side', 'lado', 'direction', 'dirección', 'direccion', 'action', 'type', 'tipo'],
  quantity: ['quantity', 'qty', 'cantidad', 'size', 'tamaño', 'tamano', 'contracts', 'volume', 'filled qty', 'filled', 'size (qty)'],
  price: ['price', 'precio', 'avg price', 'average price', 'avg fill price'],
  fillPrice: ['fill price', 'fillprice', 'precio de fill', 'precio fill', 'avg fill price'],
  entryPrice: ['entry price', 'entry', 'entrada', 'precio de entrada', 'open price', 'avg entry price'],
  exitPrice: ['exit price', 'exit', 'salida', 'precio de salida', 'close price', 'avg exit price', 'avg close price'],
  status: ['status', 'estado', 'order status'],
  commission: ['commission', 'commissions', 'comisión', 'comision', 'fee', 'fees', 'comisiones', 'commission eur'],
  time: ['placing time', 'time', 'hora', 'fecha', 'datetime', 'open time', 'opening time', 'hora de apertura', 'placed time', 'date and time'],
  closeTime: ['closing time', 'close time', 'hora de cierre', 'closed time', 'exit time'],
  orderId: ['order id', 'orderid', 'id', 'id de orden', 'ticket'],
  pnl: ['pnl', 'p&l', 'profit', 'resultado', 'realized pnl', 'net pnl', 'net pnl eur', 'beneficio'],
  stopLoss: ['stop price', 'stop', 'stop loss', 'sl'],
  takeProfit: ['take profit', 'tp', 'objetivo'],
};

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
  delimiter: ',' | ';' | '\t';
}

export interface MappedExecution {
  index: number;
  symbol: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  time: string;
  commission: number;
  orderId: string | null;
  status: string | null;
  stopLoss: number | null;
  takeProfit: number | null;
}

export interface ProposedTrade {
  key: string;
  symbol: string;
  direction: Direction;
  quantity: number;
  entryPrice: number;
  exitPrice: number | null;
  openedAt: string;
  closedAt: string | null;
  fees: number;
  pnl: number;
  pnlManual: boolean;
  stopLoss: number | null;
  takeProfit: number | null;
  riskAmount: number | null;
  importKey: string;
  duplicate: boolean;
  skipReason: string | null;
}

export function detectDelimiter(text: string): ',' | ';' | '\t' {
  const first = text.replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim()) ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 } as Record<string, number>;
  let quoted = false;
  for (const ch of first) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === ',' || ch === ';' || ch === '\t')) counts[ch]++;
  }
  if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t';
  if (counts[';'] > counts[',']) return ';';
  return ',';
}

export function parseCsv(text: string, delimiter: CsvMapping['delimiter'] = 'auto'): ParsedCsv {
  const raw = text.replace(/^\uFEFF/, '');
  const sep = delimiter === 'auto' ? detectDelimiter(raw) : delimiter;
  const records = splitRecords(raw, sep);
  if (records.length === 0) return { headers: [], rows: [], delimiter: sep };
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).filter((r) => r.some((c) => c.trim())).map((cells) => {
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? '').trim();
    });
    return row;
  });
  return { headers, rows, delimiter: sep };
}

function splitRecords(text: string, sep: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    records.push(row);
  }
  return records;
}

function normHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

/** Sugiere columnas a partir de los encabezados del fichero, sin imponer nombres. */
export function suggestMapping(headers: string[]): Partial<Record<CsvField, string>> {
  const used = new Set<string>();
  const columns: Partial<Record<CsvField, string>> = {};
  const normalized = headers.map((h) => ({ raw: h, key: normHeader(h) }));

  const pick = (field: CsvField) => {
    for (const alias of ALIASES[field]) {
      const hit = normalized.find((h) => !used.has(h.raw) && (h.key === alias || h.key.includes(alias)));
      if (hit) {
        columns[field] = hit.raw;
        used.add(hit.raw);
        return;
      }
    }
  };

  // El orden importa: fill price antes que price, closing time antes que time.
  (['symbol', 'side', 'quantity', 'fillPrice', 'entryPrice', 'exitPrice', 'price', 'status', 'commission', 'closeTime', 'time', 'orderId', 'pnl', 'stopLoss', 'takeProfit'] as CsvField[]).forEach(pick);
  return columns;
}

export function emptyTradingViewPreset(): Omit<CsvMapping, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    name: 'TradingView (configurable)',
    columns: {},
    mode: 'executions',
    filledStatus: 'Filled',
    delimiter: 'auto',
  };
}

function cell(row: Record<string, string>, columns: Partial<Record<CsvField, string>>, field: CsvField): string {
  const col = columns[field];
  if (!col) return '';
  return row[col] ?? '';
}

function parseNum(raw: string): number | null {
  if (!raw) return null;
  let s = raw.trim().replace(/\s/g, '').replace(/[^\d,.\-]/g, '');
  if (!s || s === '-' || s === '.' || s === ',') return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const frac = s.length - lastComma - 1;
    s = frac === 3 && s.indexOf(',') === lastComma ? s.replace(',', '') : s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseSide(raw: string): 'buy' | 'sell' | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (['buy', 'b', 'long', 'largo', 'compra', 'bot', 'bought'].includes(s) || s.startsWith('buy') || s.startsWith('compra')) return 'buy';
  if (['sell', 's', 'short', 'corto', 'venta', 'sld', 'sold'].includes(s) || s.startsWith('sell') || s.startsWith('venta')) return 'sell';
  return null;
}

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

/** Convierte fechas habituales a "YYYY-MM-DDTHH:MM" local, sin zona. */
export function parseCsvTime(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}:${iso[5]}`;
  // TradingView list of trades: "Sep 23, 2026, 15:49" / "Oct 6, 2026, 12:06"
  const named = s.match(/^([A-Za-z]{3})\s+(\d{1,2}),\s+(\d{4}),\s+(\d{1,2}):(\d{2})/);
  if (named) {
    const month = MONTHS[named[1].toLowerCase()];
    if (month) {
      return `${named[3]}-${month}-${named[2].padStart(2, '0')}T${named[4].padStart(2, '0')}:${named[5]}`;
    }
  }
  const dmy = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    const day = a > 12 ? a : b > 12 ? b : a; // si ambos ≤12 se asume día/mes (es-ES)
    const month = a > 12 ? b : b > 12 ? a : b;
    const hh = (dmy[4] ?? '00').padStart(2, '0');
    const mm = dmy[5] ?? '00';
    return `${dmy[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${hh}:${mm}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
  }
  return null;
}

function statusOk(status: string, filledStatus: string | null): boolean {
  if (!filledStatus) return true;
  if (!status) return true;
  return status.trim().toLowerCase() === filledStatus.trim().toLowerCase();
}

export function mapExecutions(
  rows: Record<string, string>[],
  mapping: Pick<CsvMapping, 'columns' | 'filledStatus'>
): { executions: MappedExecution[]; skipped: { index: number; reason: string }[] } {
  const executions: MappedExecution[] = [];
  const skipped: { index: number; reason: string }[] = [];
  rows.forEach((row, index) => {
    const status = cell(row, mapping.columns, 'status');
    if (!statusOk(status, mapping.filledStatus)) {
      skipped.push({ index, reason: `Estado "${status || 'vacío'}"` });
      return;
    }
    const symbol = cell(row, mapping.columns, 'symbol').toUpperCase();
    const side = parseSide(cell(row, mapping.columns, 'side'));
    const quantity = parseNum(cell(row, mapping.columns, 'quantity'));
    const price =
      parseNum(cell(row, mapping.columns, 'fillPrice')) ??
      parseNum(cell(row, mapping.columns, 'price')) ??
      parseNum(cell(row, mapping.columns, 'entryPrice'));
    const time = parseCsvTime(cell(row, mapping.columns, 'closeTime') || cell(row, mapping.columns, 'time'));
    if (!symbol || !side || !quantity || quantity <= 0 || price === null || !time) {
      skipped.push({ index, reason: 'Faltan símbolo, lado, cantidad, precio u hora' });
      return;
    }
    executions.push({
      index,
      symbol: symbol.toUpperCase(),
      side,
      quantity,
      price,
      time,
      commission: Math.abs(parseNum(cell(row, mapping.columns, 'commission')) ?? 0),
      orderId: cell(row, mapping.columns, 'orderId') || null,
      status: status || null,
      stopLoss: parseNum(cell(row, mapping.columns, 'stopLoss')),
      takeProfit: parseNum(cell(row, mapping.columns, 'takeProfit')),
    });
  });
  executions.sort((a, b) => a.time.localeCompare(b.time) || a.index - b.index);
  return { executions, skipped };
}

interface OpenLot {
  qty: number;
  price: number;
  time: string;
  commission: number;
  orderId: string | null;
  stopLoss: number | null;
  takeProfit: number | null;
}

interface OpenTrade {
  symbol: string;
  direction: Direction;
  lots: OpenLot[];
  exitQty: number;
  exitNotional: number;
  fees: number;
  openedAt: string;
  closedAt: string | null;
  orderIds: string[];
  stopLoss: number | null;
  takeProfit: number | null;
}

function vwap(lots: OpenLot[]): number {
  const qty = lots.reduce((s, l) => s + l.qty, 0);
  if (qty <= 0) return 0;
  return lots.reduce((s, l) => s + l.price * l.qty, 0) / qty;
}

function qtyOf(lots: OpenLot[]): number {
  return lots.reduce((s, l) => s + l.qty, 0);
}

/** Agrupa ejecuciones FIFO por símbolo en operaciones redondas (entrada/salida). */
export function groupExecutions(executions: MappedExecution[]): OpenTrade[] {
  const bySymbol = new Map<string, MappedExecution[]>();
  for (const ex of executions) {
    const list = bySymbol.get(ex.symbol) ?? [];
    list.push(ex);
    bySymbol.set(ex.symbol, list);
  }

  const trades: OpenTrade[] = [];

  for (const [symbol, list] of bySymbol) {
    let open: OpenTrade | null = null;

    const flush = () => {
      if (open) trades.push(open);
      open = null;
    };

    for (const ex of list) {
      const signed = ex.side === 'buy' ? ex.quantity : -ex.quantity;
      if (!open) {
        open = {
          symbol,
          direction: signed > 0 ? 'long' : 'short',
          lots: [{ qty: ex.quantity, price: ex.price, time: ex.time, commission: ex.commission, orderId: ex.orderId, stopLoss: ex.stopLoss, takeProfit: ex.takeProfit }],
          exitQty: 0,
          exitNotional: 0,
          fees: ex.commission,
          openedAt: ex.time,
          closedAt: null,
          orderIds: ex.orderId ? [ex.orderId] : [],
          stopLoss: ex.stopLoss,
          takeProfit: ex.takeProfit,
        };
        continue;
      }

      const pos = open.direction === 'long' ? qtyOf(open.lots) - open.exitQty : -(qtyOf(open.lots) - open.exitQty);
      const adding = (open.direction === 'long' && signed > 0) || (open.direction === 'short' && signed < 0);

      if (adding) {
        open.lots.push({ qty: ex.quantity, price: ex.price, time: ex.time, commission: ex.commission, orderId: ex.orderId, stopLoss: ex.stopLoss, takeProfit: ex.takeProfit });
        open.fees += ex.commission;
        if (ex.orderId) open.orderIds.push(ex.orderId);
        continue;
      }

      let remaining = ex.quantity;
      const posAbs = Math.abs(pos);
      const closeQty = Math.min(remaining, posAbs);
      open.exitQty += closeQty;
      open.exitNotional += closeQty * ex.price;
      open.fees += ex.commission * (closeQty / ex.quantity);
      open.closedAt = ex.time;
      if (ex.orderId) open.orderIds.push(ex.orderId);
      remaining -= closeQty;

      if (Math.abs((open.direction === 'long' ? 1 : -1) * (qtyOf(open.lots) - open.exitQty)) < 1e-10) {
        flush();
      }

      if (remaining > 1e-10) {
        open = {
          symbol,
          direction: ex.side === 'buy' ? 'long' : 'short',
          lots: [{ qty: remaining, price: ex.price, time: ex.time, commission: 0, orderId: ex.orderId, stopLoss: ex.stopLoss, takeProfit: ex.takeProfit }],
          exitQty: 0,
          exitNotional: 0,
          fees: ex.commission * (remaining / ex.quantity),
          openedAt: ex.time,
          closedAt: null,
          orderIds: ex.orderId ? [ex.orderId] : [],
          stopLoss: ex.stopLoss,
          takeProfit: ex.takeProfit,
        };
      }
    }
    flush();
  }

  return trades.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
}

export function tradeFingerprint(t: {
  symbol: string;
  direction: string;
  openedAt: string;
  closedAt: string | null;
  quantity: number;
  entryPrice: number;
  exitPrice: number | null;
}): string {
  return [
    canonicalFingerprintSymbol(t.symbol),
    t.direction,
    (t.openedAt || '').slice(0, 16),
    (t.closedAt ?? '').slice(0, 16),
    t.quantity.toFixed(6),
    t.entryPrice.toFixed(6),
    t.exitPrice === null ? '' : t.exitPrice.toFixed(6),
  ].join('|');
}

function canonicalFingerprintSymbol(symbol: string): string {
  const colon = symbol.lastIndexOf(':');
  return (colon >= 0 ? symbol.slice(colon + 1) : symbol).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isDuplicateTrade(existing: Trade[], candidate: {
  symbol: string;
  direction: string;
  openedAt: string;
  closedAt: string | null;
  quantity: number;
  entryPrice: number;
  exitPrice: number | null;
  importKey: string;
}): boolean {
  const fp = tradeFingerprint(candidate);
  return existing.some((t) => (t.importKey && t.importKey === candidate.importKey) || tradeFingerprint(t) === fp);
}

export function finishTrade(
  partial: {
    symbol: string;
    direction: Direction;
    quantity: number;
    entryPrice: number;
    exitPrice: number | null;
    openedAt: string;
    closedAt: string | null;
    fees: number;
    pnl?: number | null;
    stopLoss: number | null;
    takeProfit: number | null;
    importKey: string;
  },
  instruments: Instrument[],
  existing: Trade[],
  quantityMode: 'units' | 'catalog' = 'catalog'
): ProposedTrade {
  const inst = findInstrument(instruments, partial.symbol);
  const symbol = catalogSymbol(partial.symbol, instruments);
  const quantity = toCatalogQuantity(inst, partial.quantity, quantityMode);
  const normalized = { ...partial, symbol, quantity };
  const closed = Boolean(normalized.closedAt && normalized.exitPrice !== null);
  const mappedPnl = partial.pnl;
  const mult = multiplierForTrade(instruments, normalized, normalized.exitPrice ?? normalized.entryPrice);
  const computed = closed
    ? Number(computePnl(normalized.direction, normalized.entryPrice, normalized.exitPrice as number, normalized.quantity, normalized.fees, mult).toFixed(2))
    : 0;
  const pnlManual = mappedPnl !== null && mappedPnl !== undefined && Number.isFinite(mappedPnl);
  const pnl = closed ? (pnlManual ? Number((mappedPnl as number).toFixed(2)) : computed) : 0;
  const riskMult = multiplierForTrade(instruments, normalized, normalized.entryPrice);
  const riskAmount =
    normalized.stopLoss !== null
      ? Number(computeRisk(normalized.entryPrice, normalized.stopLoss, normalized.quantity, riskMult).toFixed(2))
      : null;
  const importKey = partial.importKey;
  const duplicate = isDuplicateTrade(existing, { ...normalized, importKey });
  partial = normalized;
  return {
    key: importKey,
    symbol: partial.symbol,
    direction: partial.direction,
    quantity: partial.quantity,
    entryPrice: Number(partial.entryPrice.toFixed(inst?.tickSize && inst.tickSize < 0.001 ? 6 : 5)),
    exitPrice: partial.exitPrice,
    openedAt: partial.openedAt,
    closedAt: partial.closedAt,
    fees: Number(partial.fees.toFixed(2)),
    pnl,
    pnlManual,
    stopLoss: partial.stopLoss,
    takeProfit: partial.takeProfit,
    riskAmount,
    importKey,
    duplicate,
    skipReason: duplicate ? 'Ya existe una operación igual' : null,
  };
}

export function buildProposedTrades(
  parsed: ParsedCsv,
  mapping: Pick<CsvMapping, 'columns' | 'mode' | 'filledStatus'>,
  instruments: Instrument[],
  existing: Trade[],
  quantityMode: 'units' | 'catalog' = 'catalog'
): { trades: ProposedTrade[]; skipped: { index: number; reason: string }[] } {
  if (mapping.mode === 'trades') {
    return mapClosedRows(parsed.rows, mapping, instruments, existing, quantityMode);
  }
  const { executions, skipped } = mapExecutions(parsed.rows, mapping);
  const grouped = groupExecutions(executions);
  const trades = grouped.map((g) => {
    const quantity = qtyOf(g.lots);
    const entryPrice = vwap(g.lots);
    const exitPrice = g.exitQty > 0 ? g.exitNotional / g.exitQty : null;
    const importKey = g.orderIds.length ? `csv:${g.symbol}:${g.orderIds.join(',')}` : `csv:${tradeFingerprint({
      symbol: g.symbol,
      direction: g.direction,
      openedAt: g.openedAt,
      closedAt: g.exitQty >= quantity - 1e-10 ? g.closedAt : null,
      quantity,
      entryPrice,
      exitPrice: g.exitQty >= quantity - 1e-10 ? exitPrice : null,
    })}`;
    const fullyClosed = g.exitQty >= quantity - 1e-10;
    return finishTrade(
      {
        symbol: g.symbol,
        direction: g.direction,
        quantity,
        entryPrice,
        exitPrice: fullyClosed ? exitPrice : null,
        openedAt: g.openedAt,
        closedAt: fullyClosed ? g.closedAt : null,
        fees: g.fees,
        stopLoss: g.stopLoss,
        takeProfit: g.takeProfit,
        importKey,
      },
      instruments,
      existing,
      quantityMode
    );
  });
  return { trades, skipped };
}

function mapClosedRows(
  rows: Record<string, string>[],
  mapping: Pick<CsvMapping, 'columns' | 'filledStatus'>,
  instruments: Instrument[],
  existing: Trade[],
  quantityMode: 'units' | 'catalog'
): { trades: ProposedTrade[]; skipped: { index: number; reason: string }[] } {
  const trades: ProposedTrade[] = [];
  const skipped: { index: number; reason: string }[] = [];
  rows.forEach((row, index) => {
    const status = cell(row, mapping.columns, 'status');
    if (!statusOk(status, mapping.filledStatus)) {
      skipped.push({ index, reason: `Estado "${status || 'vacío'}"` });
      return;
    }
    const symbol = cell(row, mapping.columns, 'symbol').toUpperCase();
    const side = parseSide(cell(row, mapping.columns, 'side'));
    const quantity = parseNum(cell(row, mapping.columns, 'quantity'));
    const entryPrice = parseNum(cell(row, mapping.columns, 'entryPrice')) ?? parseNum(cell(row, mapping.columns, 'price'));
    const exitPrice = parseNum(cell(row, mapping.columns, 'exitPrice')) ?? parseNum(cell(row, mapping.columns, 'fillPrice'));
    const openedAt = parseCsvTime(cell(row, mapping.columns, 'time'));
    const closedAt = parseCsvTime(cell(row, mapping.columns, 'closeTime')) ?? openedAt;
    if (!symbol || !side || !quantity || entryPrice === null || !openedAt) {
      skipped.push({ index, reason: 'Faltan símbolo, lado, cantidad, entrada u hora' });
      return;
    }
    const direction: Direction = side === 'buy' ? 'long' : 'short';
    const orderId = cell(row, mapping.columns, 'orderId');
    const importKey = orderId
      ? `csv:${symbol}:${orderId}`
      : `csv:${tradeFingerprint({ symbol, direction, openedAt, closedAt, quantity, entryPrice, exitPrice })}`;
    trades.push(
      finishTrade(
        {
          symbol,
          direction,
          quantity,
          entryPrice,
          exitPrice,
          openedAt,
          closedAt: exitPrice !== null ? closedAt : null,
          fees: Math.abs(parseNum(cell(row, mapping.columns, 'commission')) ?? 0),
          pnl: parseNum(cell(row, mapping.columns, 'pnl')),
          stopLoss: parseNum(cell(row, mapping.columns, 'stopLoss')),
          takeProfit: parseNum(cell(row, mapping.columns, 'takeProfit')),
          importKey,
        },
        instruments,
        existing,
        quantityMode
      )
    );
  });
  return { trades, skipped };
}

export function proposedToDraft(
  proposed: ProposedTrade,
  accountId: string | null,
  strategy: { id: string; name: string } | null
): Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    accountId,
    backtestId: null,
    symbol: proposed.symbol,
    direction: proposed.direction,
    openedAt: proposed.openedAt,
    closedAt: proposed.closedAt,
    quantity: proposed.quantity,
    entryPrice: proposed.entryPrice,
    exitPrice: proposed.exitPrice,
    stopLoss: proposed.stopLoss,
    takeProfit: proposed.takeProfit,
    pnl: proposed.pnl,
    fees: proposed.fees,
    riskAmount: proposed.riskAmount,
    pnlManual: proposed.pnlManual,
    riskManual: false,
    importKey: proposed.importKey,
    strategy: strategy?.name ?? '',
    strategyId: strategy?.id ?? null,
    stepsFollowed: [],
    stepsTotal: 0,
    session: 'otra',
    tags: ['importado'],
    mistakeTags: [],
    emotionBefore: null,
    emotionAfter: null,
    maePrice: null,
    mfePrice: null,
    execution: null,
    notes: '',
    images: [],
  };
}

export type { CsvImportMode };
