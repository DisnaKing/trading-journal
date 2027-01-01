import { useMemo } from 'react';
import { create } from 'zustand';
import type { Account, Backtest, CsvMapping, Database, ExternalStatus, Instrument, Journal, MissedTrade, RecoveryNotice, Strategy, Trade } from './types';
import { storage } from './lib/storage';
import { createSaver, type Saver } from './lib/saver';
import { nowIso, uid } from './lib/id';
import { emptyDatabase, migrateDb, recalcAutoTrades } from './lib/migrate';

const EMPTY_DB: Database = emptyDatabase();

/* ---------------------- Guardado diferido ----------------------
   Cada cambio marca la base como sucia y se escribe a disco 400 ms
   despues, para no machacar el fichero en cada pulsacion de tecla. */

// Se crea con el store, porque necesita escribir el estado del guardado en él.
let saver: Saver<Database> | null = null;
// Si la lectura inicial falló, guardar encima podría destruir datos que sí existen.
let savingBlocked = false;

function scheduleSave(db: Database) {
  if (!savingBlocked) saver?.schedule(db);
}

/** Envía ya lo pendiente, sin esperar (beforeunload): la cola del proceso principal mantiene el orden. */
export function sendPendingNow() {
  saver?.sendNow();
}

/** Guarda ya lo pendiente (al cerrar o recargar). Devuelve true si no queda nada sin guardar. */
export function flushSave(): Promise<boolean> {
  return saver ? saver.flush() : Promise.resolve(true);
}

/* ----------------------------- Store ----------------------------- */

export type View =
  | { name: 'dashboard' }
  | { name: 'trades' }
  | { name: 'accounts' }
  | { name: 'strategies' }
  | { name: 'backtests' }
  | { name: 'backtest'; id: string }
  | { name: 'journals' }
  | { name: 'journal'; id: string }
  | { name: 'stats' }
  | { name: 'instruments' }
  | { name: 'settings' }
  | { name: 'trade'; id: string };

interface State {
  db: Database;
  ready: boolean;
  lastSaved: string | null;
  /** Mensaje si el último guardado falló; los cambios siguen en memoria y se reintenta solo. */
  saveError: string | null;
  /** Aviso de las copias locales (no impide guardar). */
  backupWarning: string | null;
  /** La lectura inicial falló: no se muestra nada ni se guarda. */
  loadError: string | null;
  /** data.json dañado o ausente al arrancar, y qué copia importar. */
  notice: RecoveryNotice | null;
  /** Aviso de la copia local de capturas. */
  mediaWarning: string | null;
  external: ExternalStatus | null;
  view: View;
  /** null = todas las cuentas juntas. */
  activeAccountId: string | null;

  init(): Promise<void>;
  retrySave(): Promise<void>;
  dismissRecovered(): void;
  setMediaWarning(message: string | null): void;
  setExternal(status: ExternalStatus): void;
  go(view: View): void;
  setActiveAccount(id: string | null): void;

  addAccount(data: Omit<Account, 'id' | 'createdAt'>): Account;
  updateAccount(id: string, patch: Partial<Account>): void;
  deleteAccount(id: string): void;

  addStrategy(data: Omit<Strategy, 'id' | 'createdAt' | 'updatedAt'>): Strategy;
  updateStrategy(id: string, patch: Partial<Strategy>): void;
  deleteStrategy(id: string): void;

  addTrade(data: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>): Trade;
  addTrades(data: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>[]): Trade[];
  updateTrade(id: string, patch: Partial<Trade>): void;
  deleteTrade(id: string): void;

  addMissedTrade(data: Omit<MissedTrade, 'id' | 'createdAt' | 'updatedAt'>): MissedTrade;
  updateMissedTrade(id: string, patch: Partial<MissedTrade>): void;
  deleteMissedTrade(id: string): void;

  addInstrument(data: Omit<Instrument, 'id'>): Instrument;
  updateInstrument(id: string, patch: Partial<Instrument>): void;
  deleteInstrument(id: string): void;
  recalcAuto(): { updated: number; skipped: number };

  saveCsvMapping(data: Omit<CsvMapping, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): CsvMapping;
  deleteCsvMapping(id: string): void;

  addBacktest(data: Omit<Backtest, 'id' | 'createdAt' | 'updatedAt'>): Backtest;
  updateBacktest(id: string, patch: Partial<Backtest>): void;
  deleteBacktest(id: string): void;

  addJournal(data: Omit<Journal, 'id' | 'createdAt' | 'updatedAt'>): Journal;
  updateJournal(id: string, patch: Partial<Journal>): void;
  deleteJournal(id: string): void;

  replaceDb(db: Database): void;
  updateSettings(patch: Partial<Database['settings']>): void;
}

export const useStore = create<State>((set, get) => {
  /** Aplica un cambio a la base y programa el guardado. */
  const mutate = (fn: (db: Database) => Database) => {
    set((state) => {
      const db = fn(state.db);
      scheduleSave(db);
      return { db };
    });
  };

  saver = createSaver<Database>({
    save: (db) => storage.saveDb(db),
    onChange: (state) =>
      set({
        saveError: state.error,
        backupWarning: state.warnings[0] ?? null,
        ...(state.savedAt ? { lastSaved: new Date(state.savedAt).toISOString() } : {}),
      }),
  });

  return {
    db: EMPTY_DB,
    ready: false,
    lastSaved: null,
    saveError: null,
    backupWarning: null,
    loadError: null,
    notice: null,
    mediaWarning: null,
    external: null,
    view: { name: 'dashboard' },
    activeAccountId: null,

    async init() {
      const loaded = await storage.loadDb();
      if (!loaded.ok) {
        savingBlocked = true;
        set({ ready: true, loadError: loaded.error });
        return;
      }
      savingBlocked = false;
      void storage.getExternal().then((external) => set({ external }));
      storage.onBackupStatus((external) => set({ external }));
      storage.onBackupWarning((mediaWarning) => set({ mediaWarning }));
      storage.onNotice((notice) => set({ notice }));
      const db: Database = migrateDb(loaded.db);
      // La cuenta activa guardada puede haberse borrado entre sesiones.
      const saved = db.settings?.activeAccountId ?? null;
      const stillExists = saved && db.accounts.some((a) => a.id === saved);
      set({
        db,
        ready: true,
        loadError: null,
        notice: loaded.notice ?? null,
        activeAccountId: stillExists ? saved : null,
      });
      // Persistir la migración (versión, catálogo, estrategia por operación).
      if (
        (loaded.db.version ?? 1) < db.version ||
        !Array.isArray((loaded.db as Database).instruments) ||
        !Array.isArray((loaded.db as Database).missedTrades)
      ) {
        scheduleSave(db);
      }
    },

    async retrySave() {
      await flushSave();
    },

    dismissRecovered() {
      set({ notice: null });
      void storage.dismissNotice();
    },

    setMediaWarning(mediaWarning) {
      set({ mediaWarning });
    },

    setExternal(external) {
      set({ external });
    },

    go(view) {
      set({ view });
    },

    setActiveAccount(id) {
      set({ activeAccountId: id });
      mutate((db) => ({ ...db, settings: { ...db.settings, activeAccountId: id } }));
    },

    /* --------------------------- Cuentas --------------------------- */

    addAccount(data) {
      const account: Account = { ...data, id: uid('acc'), createdAt: nowIso() };
      mutate((db) => ({ ...db, accounts: [...db.accounts, account] }));
      // La primera cuenta pasa a ser la activa automaticamente.
      if (get().db.accounts.length === 0) set({ activeAccountId: account.id });
      return account;
    },

    updateAccount(id, patch) {
      mutate((db) => ({
        ...db,
        accounts: db.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }));
    },

    deleteAccount(id) {
      mutate((db) => ({
        ...db,
        accounts: db.accounts.filter((a) => a.id !== id),
        // Los trades de esa cuenta se van con ella.
        trades: db.trades.filter((t) => t.accountId !== id),
        missedTrades: db.missedTrades.filter((t) => t.accountId !== id),
        // Los journals sobreviven, pero pierden el vinculo.
        journals: db.journals.map((j) => (j.accountId === id ? { ...j, accountId: null } : j)),
      }));
      if (get().activeAccountId === id) set({ activeAccountId: null });
    },

    /* ------------------------- Estrategias ------------------------- */

    addStrategy(data) {
      const strategy: Strategy = { ...data, id: uid('str'), createdAt: nowIso(), updatedAt: nowIso() };
      mutate((db) => ({ ...db, strategies: [...db.strategies, strategy] }));
      return strategy;
    },

    updateStrategy(id, patch) {
      mutate((db) => ({
        ...db,
        strategies: db.strategies.map((s) =>
          s.id === id ? { ...s, ...patch, updatedAt: nowIso() } : s
        ),
      }));
    },

    deleteStrategy(id) {
      mutate((db) => ({
        ...db,
        strategies: db.strategies.filter((s) => s.id !== id),
        // Las cuentas se quedan sin estrategia, pero no se tocan sus operaciones.
        accounts: db.accounts.map((a) => (a.strategyId === id ? { ...a, strategyId: null } : a)),
        // Las operaciones conservan el nombre y el porcentaje que ya tenían:
        // lo que se hizo aquel día no cambia porque hoy borres la estrategia.
        trades: db.trades.map((t) => (t.strategyId === id ? { ...t, strategyId: null } : t)),
        missedTrades: db.missedTrades.map((t) => (t.strategyId === id ? { ...t, strategyId: null } : t)),
      }));
    },

    /* -------------------------- Operaciones -------------------------- */

    addTrade(data) {
      const trade: Trade = { ...data, id: uid('trd'), createdAt: nowIso(), updatedAt: nowIso() };
      mutate((db) => ({ ...db, trades: [...db.trades, trade] }));
      return trade;
    },

    addTrades(data) {
      const created = data.map((item) => ({ ...item, id: uid('trd'), createdAt: nowIso(), updatedAt: nowIso() }));
      mutate((db) => ({ ...db, trades: [...db.trades, ...created] }));
      return created;
    },

    updateTrade(id, patch) {
      mutate((db) => ({
        ...db,
        trades: db.trades.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: nowIso() } : t)),
      }));
    },

    deleteTrade(id) {
      mutate((db) => ({
        ...db,
        trades: db.trades.filter((t) => t.id !== id),
        // Y se limpian los bloques de journal que apuntaban a ese trade.
        journals: db.journals.map((j) => ({
          ...j,
          blocks: j.blocks.filter((b) => !(b.type === 'trade' && b.tradeId === id)),
        })),
      }));
    },

    addMissedTrade(data) {
      const missed: MissedTrade = { ...data, id: uid('msd'), createdAt: nowIso(), updatedAt: nowIso() };
      mutate((db) => ({ ...db, missedTrades: [...db.missedTrades, missed] }));
      return missed;
    },

    updateMissedTrade(id, patch) {
      mutate((db) => ({
        ...db,
        missedTrades: db.missedTrades.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: nowIso() } : t)),
      }));
    },

    deleteMissedTrade(id) {
      mutate((db) => ({ ...db, missedTrades: db.missedTrades.filter((t) => t.id !== id) }));
    },

    /* -------------------------- Backtesting -------------------------- */

    addBacktest(data) {
      const backtest: Backtest = { ...data, id: uid('bt'), createdAt: nowIso(), updatedAt: nowIso() };
      mutate((db) => ({ ...db, backtests: [...db.backtests, backtest] }));
      return backtest;
    },

    updateBacktest(id, patch) {
      mutate((db) => ({
        ...db,
        backtests: db.backtests.map((b) =>
          b.id === id ? { ...b, ...patch, updatedAt: nowIso() } : b
        ),
      }));
    },

    deleteBacktest(id) {
      mutate((db) => ({
        ...db,
        backtests: db.backtests.filter((b) => b.id !== id),
        trades: db.trades.filter((t) => t.backtestId !== id),
      }));
    },

    /* ---------------------------- Journals ---------------------------- */

    addJournal(data) {
      const journal: Journal = {
        ...data,
        preSession: data.preSession ?? get().db.settings.preSessionTemplate.map((item) => ({ ...item, done: false })),
        id: uid('jrn'),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      mutate((db) => ({ ...db, journals: [...db.journals, journal] }));
      return journal;
    },

    updateJournal(id, patch) {
      mutate((db) => ({
        ...db,
        journals: db.journals.map((j) =>
          j.id === id ? { ...j, ...patch, updatedAt: nowIso() } : j
        ),
      }));
    },

    deleteJournal(id) {
      mutate((db) => ({ ...db, journals: db.journals.filter((j) => j.id !== id) }));
    },

    addInstrument(data) {
      const instrument: Instrument = { ...data, id: uid('ins'), aliases: data.aliases ?? [] };
      mutate((db) => ({ ...db, instruments: [...db.instruments, instrument] }));
      return instrument;
    },

    updateInstrument(id, patch) {
      mutate((db) => ({
        ...db,
        instruments: db.instruments.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      }));
    },

    deleteInstrument(id) {
      mutate((db) => ({ ...db, instruments: db.instruments.filter((item) => item.id !== id) }));
    },

    recalcAuto() {
      const result = recalcAutoTrades(get().db);
      mutate(() => result.db);
      return { updated: result.updated, skipped: result.skipped };
    },

    saveCsvMapping(data) {
      const now = nowIso();
      if (data.id) {
        const mapping: CsvMapping = {
          id: data.id,
          name: data.name,
          columns: data.columns,
          mode: data.mode,
          filledStatus: data.filledStatus,
          delimiter: data.delimiter,
          createdAt: get().db.csvMappings.find((m) => m.id === data.id)?.createdAt ?? now,
          updatedAt: now,
        };
        mutate((db) => ({
          ...db,
          csvMappings: db.csvMappings.map((m) => (m.id === mapping.id ? mapping : m)),
        }));
        return mapping;
      }
      const mapping: CsvMapping = {
        id: uid('map'),
        name: data.name,
        columns: data.columns,
        mode: data.mode,
        filledStatus: data.filledStatus,
        delimiter: data.delimiter,
        createdAt: now,
        updatedAt: now,
      };
      mutate((db) => ({ ...db, csvMappings: [...db.csvMappings, mapping] }));
      return mapping;
    },

    deleteCsvMapping(id) {
      mutate((db) => ({ ...db, csvMappings: db.csvMappings.filter((m) => m.id !== id) }));
    },

    replaceDb(db) {
      const merged: Database = migrateDb(db);
      set({ db: merged, activeAccountId: null });
      scheduleSave(merged);
    },

    updateSettings(patch) {
      mutate((db) => ({ ...db, settings: { ...db.settings, ...patch } }));
    },
  };
});

/* --------------------------- Selectores --------------------------- */

/**
 * Operaciones de la cuenta activa (o de todas las cuentas si no hay ninguna).
 * El filtrado va en un useMemo y no dentro del selector: si el selector
 * devolviera un array nuevo en cada lectura, React entraria en bucle.
 */
export function useLiveTrades(): Trade[] {
  const trades = useStore((s) => s.db.trades);
  const activeAccountId = useStore((s) => s.activeAccountId);

  return useMemo(
    () =>
      trades.filter((t) =>
        t.backtestId ? false : activeAccountId ? t.accountId === activeAccountId : Boolean(t.accountId)
      ),
    [trades, activeAccountId]
  );
}

export function useAccounts(): Account[] {
  return useStore((s) => s.db.accounts);
}

/** Capital inicial del ambito activo: una cuenta, o la suma de todas. */
export function useInitialBalance(): number {
  return useStore((s) => {
    const accounts = s.activeAccountId
      ? s.db.accounts.filter((a) => a.id === s.activeAccountId)
      : s.db.accounts.filter((a) => !a.archived);
    return accounts.reduce((sum, a) => sum + (a.initialBalance || 0), 0);
  });
}

/** Moneda a usar en la cabecera: la de la cuenta activa, o la mas repetida. */
export function useCurrency(): Account['currency'] {
  return useStore((s) => {
    if (s.activeAccountId) {
      return s.db.accounts.find((a) => a.id === s.activeAccountId)?.currency ?? 'EUR';
    }
    const counts = new Map<Account['currency'], number>();
    for (const account of s.db.accounts) {
      counts.set(account.currency, (counts.get(account.currency) || 0) + 1);
    }
    let best: Account['currency'] = 'EUR';
    let max = 0;
    for (const [currency, count] of counts) {
      if (count > max) {
        max = count;
        best = currency;
      }
    }
    return best;
  });
}
