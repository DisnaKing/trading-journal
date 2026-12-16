import { useMemo } from 'react';
import { create } from 'zustand';
import type { Account, Backtest, Database, Journal, Strategy, Trade } from './types';
import { storage } from './lib/storage';
import { nowIso, uid } from './lib/id';

const EMPTY_DB: Database = {
  version: 1,
  accounts: [],
  strategies: [],
  trades: [],
  backtests: [],
  journals: [],
  settings: { locale: 'es-ES', activeAccountId: null },
};

/* ---------------------- Guardado diferido ----------------------
   Cada cambio marca la base como sucia y se escribe a disco 400 ms
   despues, para no machacar el fichero en cada pulsacion de tecla. */

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pending: Database | null = null;

function scheduleSave(db: Database, onSaved: (at: string) => void) {
  pending = db;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const snapshot = pending;
    pending = null;
    if (snapshot) {
      storage.saveDb(snapshot).then(() => onSaved(nowIso()));
    }
  }, 400);
}

/** Fuerza el guardado pendiente (al cerrar la ventana). */
export function flushSave() {
  if (saveTimer && pending) {
    clearTimeout(saveTimer);
    saveTimer = null;
    const snapshot = pending;
    pending = null;
    void storage.saveDb(snapshot);
  }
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
  | { name: 'settings' };

interface State {
  db: Database;
  ready: boolean;
  lastSaved: string | null;
  view: View;
  /** null = todas las cuentas juntas. */
  activeAccountId: string | null;

  init(): Promise<void>;
  go(view: View): void;
  setActiveAccount(id: string | null): void;

  addAccount(data: Omit<Account, 'id' | 'createdAt'>): Account;
  updateAccount(id: string, patch: Partial<Account>): void;
  deleteAccount(id: string): void;

  addStrategy(data: Omit<Strategy, 'id' | 'createdAt' | 'updatedAt'>): Strategy;
  updateStrategy(id: string, patch: Partial<Strategy>): void;
  deleteStrategy(id: string): void;

  addTrade(data: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>): Trade;
  updateTrade(id: string, patch: Partial<Trade>): void;
  deleteTrade(id: string): void;

  addBacktest(data: Omit<Backtest, 'id' | 'createdAt' | 'updatedAt'>): Backtest;
  updateBacktest(id: string, patch: Partial<Backtest>): void;
  deleteBacktest(id: string): void;

  addJournal(data: Omit<Journal, 'id' | 'createdAt' | 'updatedAt'>): Journal;
  updateJournal(id: string, patch: Partial<Journal>): void;
  deleteJournal(id: string): void;

  replaceDb(db: Database): void;
}

export const useStore = create<State>((set, get) => {
  /** Aplica un cambio a la base y programa el guardado. */
  const mutate = (fn: (db: Database) => Database) => {
    set((state) => {
      const db = fn(state.db);
      scheduleSave(db, (at) => set({ lastSaved: at }));
      return { db };
    });
  };

  return {
    db: EMPTY_DB,
    ready: false,
    lastSaved: null,
    view: { name: 'dashboard' },
    activeAccountId: null,

    async init() {
      const loaded = await storage.loadDb();
      const db: Database = { ...EMPTY_DB, ...(loaded || {}) };
      // La cuenta activa guardada puede haberse borrado entre sesiones.
      const saved = db.settings?.activeAccountId ?? null;
      const stillExists = saved && db.accounts.some((a) => a.id === saved);
      set({ db, ready: true, activeAccountId: stillExists ? saved : null });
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
      }));
    },

    /* -------------------------- Operaciones -------------------------- */

    addTrade(data) {
      const trade: Trade = { ...data, id: uid('trd'), createdAt: nowIso(), updatedAt: nowIso() };
      mutate((db) => ({ ...db, trades: [...db.trades, trade] }));
      return trade;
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
      const journal: Journal = { ...data, id: uid('jrn'), createdAt: nowIso(), updatedAt: nowIso() };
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

    replaceDb(db) {
      const merged: Database = { ...EMPTY_DB, ...db };
      set({ db: merged, activeAccountId: null });
      scheduleSave(merged, (at) => set({ lastSaved: at }));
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
