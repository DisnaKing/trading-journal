import {
  DB_VERSION,
  defaultPreSessionTemplate,
  type Account,
  type ChecklistItem,
  type CsvMapping,
  type Database,
  type Instrument,
  type Journal,
  type MissedTrade,
  type Strategy,
  type Trade,
} from '../types';
import { computePnl, computeRisk } from './calc';
import { normalizeA11ySettings } from './a11ySettings';
import { defaultInstruments, findInstrument, multiplierForTrade } from './instruments';
import { uid } from './id';

/* Migración versionada e idempotente de data.json.
   Las copias antiguas (versión 1, sin catálogo) siguen importándose. */

const EPS = 0.02;

export function emptyDatabase(): Database {
  return {
    version: DB_VERSION,
    accounts: [],
    strategies: [],
    trades: [],
    missedTrades: [],
    backtests: [],
    journals: [],
    instruments: defaultInstruments(uid),
    csvMappings: [],
    settings: {
      locale: 'es-ES',
      activeAccountId: null,
      preSessionTemplate: defaultPreSessionTemplate(),
      fontScale: 100,
      reduceMotion: false,
      highContrast: false,
      colorBlind: false,
    },
  };
}

function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function almostEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS;
}

function normalizeTrade(raw: Trade): Trade {
  return {
    ...raw,
    images: Array.isArray(raw.images) ? raw.images : [],
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    stepsFollowed: Array.isArray(raw.stepsFollowed) ? raw.stepsFollowed : [],
    strategy: typeof raw.strategy === 'string' ? raw.strategy : '',
    strategyId: raw.strategyId ?? null,
    riskAmount: raw.riskAmount ?? null,
    stopLoss: raw.stopLoss ?? null,
    takeProfit: raw.takeProfit ?? null,
    exitPrice: raw.exitPrice ?? null,
    closedAt: raw.closedAt ?? null,
    fees: raw.fees || 0,
    pnl: typeof raw.pnl === 'number' ? raw.pnl : 0,
    importKey: raw.importKey ?? null,
    mistakeTags: Array.isArray(raw.mistakeTags) ? raw.mistakeTags : [],
    emotionBefore: typeof raw.emotionBefore === 'string' && raw.emotionBefore ? raw.emotionBefore : null,
    emotionAfter: typeof raw.emotionAfter === 'string' && raw.emotionAfter ? raw.emotionAfter : null,
    maePrice: typeof raw.maePrice === 'number' && Number.isFinite(raw.maePrice) ? raw.maePrice : null,
    mfePrice: typeof raw.mfePrice === 'number' && Number.isFinite(raw.mfePrice) ? raw.mfePrice : null,
  };
}

function normalizeAccount(raw: Account): Account {
  return {
    ...raw,
    dailyLossLimit: raw.dailyLossLimit ?? null,
    drawdownMode: raw.drawdownMode === 'trailing' ? 'trailing' : raw.kind === 'fondeo' ? (raw.drawdownMode ?? 'static') : (raw.drawdownMode ?? null),
    minDays: raw.minDays ?? null,
    profitTarget: raw.profitTarget ?? null,
    maxDrawdown: raw.maxDrawdown ?? null,
  };
}

function normalizeMissed(raw: MissedTrade): MissedTrade {
  return {
    ...raw,
    accountId: raw.accountId ?? null,
    strategy: typeof raw.strategy === 'string' ? raw.strategy : '',
    strategyId: raw.strategyId ?? null,
    session: raw.session || 'otra',
    entryPrice: raw.entryPrice ?? null,
    stopLoss: raw.stopLoss ?? null,
    takeProfit: raw.takeProfit ?? null,
    outcome: raw.outcome === 'objetivo' || raw.outcome === 'stop' || raw.outcome === 'otro' ? raw.outcome : 'sin-definir',
    hypotheticalR: typeof raw.hypotheticalR === 'number' && Number.isFinite(raw.hypotheticalR) ? raw.hypotheticalR : null,
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    images: Array.isArray(raw.images) ? raw.images : [],
  };
}

function normalizeChecklist(items: unknown): ChecklistItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item): item is ChecklistItem => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `pre_${Math.random().toString(36).slice(2, 8)}`,
      text: typeof item.text === 'string' ? item.text : '',
      done: Boolean(item.done),
    }));
}

function normalizeJournal(raw: Journal): Journal {
  return {
    ...raw,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    blocks: Array.isArray(raw.blocks) ? raw.blocks : [],
    preSession: normalizeChecklist(raw.preSession),
    mood: raw.mood ?? null,
    pinned: Boolean(raw.pinned),
  };
}

function assignStrategy(trade: Trade, accounts: Account[], strategies: Strategy[]): Trade {
  if (trade.strategyId) {
    const known = strategies.find((s) => s.id === trade.strategyId);
    if (known && !trade.strategy) return { ...trade, strategy: known.name };
    return trade;
  }
  if (trade.strategy) {
    const byName = strategies.find((s) => s.name === trade.strategy);
    if (byName) return { ...trade, strategyId: byName.id };
  }
  if (!trade.accountId) return trade;
  const account = accounts.find((a) => a.id === trade.accountId);
  if (!account?.strategyId) return trade;
  const strategy = strategies.find((s) => s.id === account.strategyId);
  return {
    ...trade,
    strategyId: account.strategyId,
    strategy: trade.strategy || strategy?.name || '',
  };
}

/**
 * Recalcula PnL y riesgo de operaciones antiguas solo cuando el valor guardado
 * coincide con la fórmula vieja (sin multiplicador). Lo que el usuario escribió
 * a mano se conserva y se marca como manual.
 */
export function applyMultiplierToTrade(trade: Trade, instruments: Instrument[], forceAuto = false): Trade {
  const next = { ...trade };
  const closed = Boolean(trade.closedAt && trade.exitPrice !== null && Number.isFinite(trade.exitPrice));
  const entry = trade.entryPrice;
  const qty = trade.quantity;

  if (closed && Number.isFinite(entry) && qty > 0) {
    const oldPnl = computePnl(trade.direction, entry, trade.exitPrice as number, qty, trade.fees, 1);
    const mult = multiplierForTrade(instruments, trade, trade.exitPrice);
    const newPnl = Number(computePnl(trade.direction, entry, trade.exitPrice as number, qty, trade.fees, mult).toFixed(2));
    const stored = trade.pnl;
    if (trade.pnlManual === true && !forceAuto) {
      next.pnlManual = true;
    } else if (forceAuto || trade.pnlManual === false) {
      next.pnl = newPnl;
      next.pnlManual = false;
    } else if (almostEqual(stored, oldPnl)) {
      // Coincide con la fórmula antigua (sin multiplicador): se recalcula.
      next.pnl = newPnl;
      next.pnlManual = false;
    } else {
      // No coincide con la fórmula antigua: lo escribió el usuario o el broker.
      next.pnlManual = true;
    }
  }

  if (trade.stopLoss !== null && Number.isFinite(entry) && qty > 0) {
    const oldRisk = Math.abs(entry - trade.stopLoss) * qty;
    const mult = multiplierForTrade(instruments, trade, entry);
    const newRisk = Number(computeRisk(entry, trade.stopLoss, qty, mult).toFixed(2));
    if (trade.riskManual === true && !forceAuto) {
      next.riskManual = true;
    } else if (trade.riskAmount === null || trade.riskAmount === undefined) {
      next.riskAmount = newRisk;
      next.riskManual = false;
    } else if (trade.riskManual === false || forceAuto || almostEqual(trade.riskAmount, oldRisk)) {
      next.riskAmount = newRisk;
      next.riskManual = false;
    } else {
      next.riskManual = true;
    }
  }

  return next;
}

function seedInstruments(existing: Instrument[], fromVersion: number, freshInstall: boolean): Instrument[] {
  const normalized = existing.map((item) => ({
    ...item,
    aliases: Array.isArray(item.aliases) ? item.aliases : [],
    pnlMode: item.pnlMode === 'divide-by-price' ? ('divide-by-price' as const) : ('fixed' as const),
    quantityUnit: item.quantityUnit || (item.kind === 'future' ? 'contratos' : 'lotes'),
  }));
  // Se siembra al migrar desde v1 o en una instalación nueva. Si el usuario vacía el catálogo después, se respeta.
  if (normalized.length === 0 && (fromVersion < 2 || freshInstall)) return defaultInstruments(uid);
  return normalized;
}

function normalizeMapping(raw: CsvMapping): CsvMapping {
  return {
    ...raw,
    columns: raw.columns && typeof raw.columns === 'object' ? raw.columns : {},
    mode: raw.mode === 'trades' ? 'trades' : 'executions',
    filledStatus: raw.filledStatus ?? null,
    delimiter: raw.delimiter || 'auto',
  };
}

/**
 * Acepta un JSON antiguo o actual y devuelve una base completa en la versión vigente.
 * Sin `version` se trata como v1: pasa por el recálculo con multiplicador y por v3.
 */
export function migrateDb(input: unknown): Database {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<Database> & Record<string, unknown>;
  const fromVersion = typeof raw.version === 'number' ? raw.version : 1;

  const accounts = asList<Account>(raw.accounts).map(normalizeAccount);
  const strategies = asList<Strategy>(raw.strategies);
  const freshInstall = accounts.length === 0 && asList(raw.trades).length === 0 && strategies.length === 0;
  const instruments = seedInstruments(asList<Instrument>(raw.instruments), fromVersion, freshInstall);
  const csvMappings = asList<CsvMapping>(raw.csvMappings).map(normalizeMapping);

  let trades = asList<Trade>(raw.trades).map(normalizeTrade).map((t) => assignStrategy(t, accounts, strategies));

  // El recálculo con multiplicador solo se aplica al pasar de la versión 1:
  // en la 2 ya está hecho y repetirlo no debe pisar nada.
  if (fromVersion < 2) {
    trades = trades.map((t) => applyMultiplierToTrade(t, instruments));
  } else {
    trades = trades.map((t) => {
      if (t.riskAmount === null && t.stopLoss !== null && t.quantity > 0) {
        return applyMultiplierToTrade(t, instruments);
      }
      return t;
    });
  }

  const settingsRaw = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const template = normalizeChecklist((settingsRaw as { preSessionTemplate?: unknown }).preSessionTemplate);
  const settings = settingsRaw as { locale?: unknown; activeAccountId?: unknown };
  const a11y = normalizeA11ySettings(settingsRaw as Record<string, unknown>);

  return {
    version: DB_VERSION,
    accounts,
    strategies,
    trades,
    missedTrades: asList<MissedTrade>(raw.missedTrades).map(normalizeMissed),
    backtests: asList(raw.backtests),
    journals: asList<Journal>(raw.journals).map(normalizeJournal),
    instruments,
    csvMappings,
    settings: {
      locale: typeof settings.locale === 'string' ? settings.locale : 'es-ES',
      activeAccountId: typeof settings.activeAccountId === 'string' ? settings.activeAccountId : null,
      preSessionTemplate: template.length ? template.map((item) => ({ ...item, done: false })) : defaultPreSessionTemplate(),
      ...a11y,
    },
  };
}

/** Recalcula operaciones automáticas tras editar el catálogo. No toca las manuales. */
export function recalcAutoTrades(db: Database): { db: Database; updated: number; skipped: number } {
  let updated = 0;
  let skipped = 0;
  const trades = db.trades.map((trade) => {
    if (trade.pnlManual || trade.riskManual) {
      skipped++;
      return trade;
    }
    const next = applyMultiplierToTrade({ ...trade, pnlManual: false, riskManual: false }, db.instruments, true);
    if (next.pnl !== trade.pnl || next.riskAmount !== trade.riskAmount) updated++;
    return next;
  });
  return { db: { ...db, trades }, updated, skipped };
}

export function instrumentKnown(instruments: Instrument[], symbol: string): boolean {
  return Boolean(findInstrument(instruments, symbol));
}
