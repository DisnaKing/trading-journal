import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Trade } from './types';
import { flushSave, sendPendingNow, useCurrency, useInitialBalance, useStore, type View } from './store';
import { Sidebar } from './components/Sidebar';
import { TradeForm, type TradeDraft } from './components/TradeForm';
import { RadioPills, Toast } from './components/ui';
import { Alerts } from './components/Alerts';
import { Shortcuts, dialogOpen, isTypingTarget } from './components/Shortcuts';
import { applyA11ySettings } from './lib/a11ySettings';
import { Dashboard } from './views/Dashboard';
import { Trades } from './views/Trades';
import { Accounts } from './views/Accounts';
import { Strategies } from './views/Strategies';
import { Backtests } from './views/Backtests';
import { BacktestDetail } from './views/BacktestDetail';
import { Journals } from './views/Journals';
import { JournalEditor } from './views/JournalEditor';
import { Stats } from './views/Stats';
import { Settings } from './views/Settings';
import { Instruments } from './views/Instruments';
import { TradeDetail } from './views/TradeDetail';
import { storage } from './lib/storage';

const TITLES: Record<View['name'], string> = {
  dashboard: 'Resumen',
  trades: 'Operaciones',
  stats: 'Estadísticas',
  instruments: 'Instrumentos',
  accounts: 'Cuentas',
  strategies: 'Estrategias',
  backtests: 'Backtesting',
  backtest: 'Sesión de backtesting',
  journals: 'Diario',
  journal: 'Entrada del diario',
  settings: 'Ajustes',
  trade: 'Detalle de la operación',
};

/** En qué vistas tiene sentido el selector de cuenta de la barra superior. */
const ACCOUNT_SCOPED: View['name'][] = ['dashboard', 'trades', 'stats'];

type Editing = { trade?: Trade; backtestId: string | null } | null;

export default function App() {
  const ready = useStore((s) => s.ready);
  const loadError = useStore((s) => s.loadError);
  const init = useStore((s) => s.init);
  const view = useStore((s) => s.view);
  const go = useStore((s) => s.go);
  const db = useStore((s) => s.db);
  const accounts = useStore((s) => s.db.accounts);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const setActiveAccount = useStore((s) => s.setActiveAccount);
  const addTrade = useStore((s) => s.addTrade);
  const updateTrade = useStore((s) => s.updateTrade);
  const deleteTrade = useStore((s) => s.deleteTrade);

  const currency = useCurrency();
  const initialBalance = useInitialBalance();

  const [editing, setEditing] = useState<Editing>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const previousView = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('tj-theme') || 'dark';
    void init();
  }, [init]);

  // Al recargar se intenta escribir lo pendiente; al cerrar, main pide vaciarlo y espera el resultado.
  useEffect(() => {
    // Al recargar no hay tiempo de esperar: lo pendiente sale ya hacia el proceso principal.
    const onUnload = () => sendPendingNow();
    window.addEventListener('beforeunload', onUnload);
    const stopFlush = storage.onFlushRequest(flushSave);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      stopFlush();
    };
  }, []);

  // Cada seccion empieza por arriba, sin heredar el scroll de la anterior.
  useEffect(() => {
    document.title = `${TITLES[view.name]} · Trading Journal`;
    mainRef.current?.scrollTo({ top: 0 });
    const key = view.name === 'backtest' || view.name === 'journal' || view.name === 'trade' ? `${view.name}:${view.id}` : view.name;
    if (previousView.current !== null && previousView.current !== key) {
      headingRef.current?.focus();
    }
    previousView.current = key;
  }, [view]);

  const backtestId = view.name === 'backtest' ? view.id : null;

  const openNewTrade = useCallback(() => {
    setEditing({ backtestId });
  }, [backtestId]);

  useEffect(() => {
    applyA11ySettings(db.settings);
  }, [db.settings]);

  // Ctrl+N para registrar una operación sin soltar el teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (dialogOpen()) return;
        if (accounts.length || backtestId) openNewTrade();
      }
      if (e.key === 'F1' || (e.key === '?' && !isTypingTarget(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        if (dialogOpen()) return;
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openNewTrade, accounts.length, backtestId]);

  const known = useMemo(
    () => ({
      symbols: [...new Set(db.trades.map((t) => t.symbol))].filter(Boolean).sort(),
      strategies: [...new Set(db.trades.map((t) => t.strategy))].filter(Boolean).sort(),
      tags: [...new Set(db.trades.flatMap((t) => t.tags))].sort(),
      mistakes: [...new Set(db.trades.flatMap((t) => t.mistakeTags || []))].sort(),
    }),
    [db.trades]
  );

  if (!ready) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100vh' }} className="faint">
        Cargando…
      </div>
    );
  }

  if (loadError) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100vh', padding: 24 }}>
        <div className="card" style={{ maxWidth: 560 }}>
          <div className="card-head">
            <h1>No se han podido leer tus datos</h1>
          </div>
          <p className="dim" style={{ fontSize: 13, marginTop: 0 }}>
            {loadError}
          </p>
          <p className="dim" style={{ fontSize: 13 }}>
            Para no pisar nada, la aplicación no guarda cambios hasta que se pueda leer el fichero. Cierra otros
            programas que lo usen, comprueba los permisos de la carpeta y vuelve a intentarlo.
          </p>
          <div className="row wrap">
            <button className="btn btn-primary" onClick={() => void init()}>
              Reintentar
            </button>
            <button className="btn" onClick={() => void storage.openDataDir()}>
              Abrir carpeta de datos
            </button>
          </div>
        </div>
      </div>
    );
  }

  const showAccountPicker = ACCOUNT_SCOPED.includes(view.name) && accounts.length > 0;
  const canAddTrade = view.name === 'backtest' || (ACCOUNT_SCOPED.includes(view.name) && accounts.length > 0);

  const saveTrade = (draft: TradeDraft) => {
    if (editing?.trade) {
      updateTrade(editing.trade.id, draft);
      setToast('Operación actualizada');
    } else {
      addTrade(draft);
      setToast('Operación registrada');
    }
    setEditing(null);
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Saltar al contenido
      </a>
      <Sidebar />

      <main className="main" id="main" ref={mainRef} tabIndex={-1}>
        <div className="topbar">
          <div>
            <h1 ref={headingRef} tabIndex={-1}>
              {TITLES[view.name]}
            </h1>
            {showAccountPicker && (
              <div className="topbar-sub">
                {activeAccountId
                  ? accounts.find((a) => a.id === activeAccountId)?.name
                  : `Todas las cuentas (${accounts.filter((a) => !a.archived).length})`}
              </div>
            )}
          </div>

          <div className="topbar-actions">
            {showAccountPicker && (
              <RadioPills
                label="Cuenta activa"
                value={activeAccountId ?? 'all'}
                onChange={(id) => setActiveAccount(id === 'all' ? null : id)}
                options={[
                  ...(accounts.length > 1 ? [{ value: 'all', label: 'Todas' }] : []),
                  ...accounts
                    .filter((a) => !a.archived || a.id === activeAccountId)
                    .map((account) => ({
                      value: account.id,
                      label: (
                        <>
                          <span className="dot" style={{ background: account.color }} />
                          {account.name}
                        </>
                      ),
                    })),
                ]}
              />
            )}

            {canAddTrade && (
              <button className="btn btn-primary" onClick={openNewTrade} aria-label="Nueva operación" title="Ctrl+N">
                <Plus size={14} /> Operación
              </button>
            )}
          </div>
        </div>

        {view.name === 'dashboard' && (
          <Dashboard currency={currency} initialBalance={initialBalance} onNewTrade={openNewTrade} />
        )}
        {view.name === 'trades' && (
          <Trades
            currency={currency}
            initialBalance={initialBalance}
            onNewTrade={openNewTrade}
            onEditTrade={(trade) => setEditing({ trade, backtestId: null })}
            onOpenTrade={(trade) => go({ name: 'trade', id: trade.id })}
          />
        )}
        {view.name === 'trade' && (
          <TradeDetail
            id={view.id}
            currency={currency}
            onEdit={(id) => {
              const trade = db.trades.find((t) => t.id === id);
              if (trade) setEditing({ trade, backtestId: trade.backtestId });
            }}
          />
        )}
        {view.name === 'stats' && <Stats currency={currency} initialBalance={initialBalance} />}
        {view.name === 'accounts' && <Accounts />}
        {view.name === 'strategies' && <Strategies />}
        {view.name === 'instruments' && <Instruments />}
        {view.name === 'backtests' && <Backtests />}
        {view.name === 'backtest' && (
          <BacktestDetail
            id={view.id}
            onNewTrade={openNewTrade}
            onEditTrade={(trade) => setEditing({ trade, backtestId: view.id })}
            onOpenTrade={(trade) => go({ name: 'trade', id: trade.id })}
          />
        )}
        {view.name === 'journals' && <Journals />}
        {view.name === 'journal' && <JournalEditor id={view.id} currency={currency} />}
        {view.name === 'settings' && <Settings onToast={setToast} />}
      </main>

      {editing && (
        <TradeForm
          trade={editing.trade}
          accountId={editing.trade?.accountId ?? (editing.backtestId ? null : activeAccountId ?? accounts[0]?.id ?? null)}
          backtestId={editing.backtestId}
          accounts={accounts.filter((a) => !a.archived)}
          currency={
            editing.backtestId
              ? db.backtests.find((b) => b.id === editing.backtestId)?.currency ?? currency
              : currency
          }
          knownSymbols={known.symbols}
          knownStrategies={known.strategies}
          knownTags={known.tags}
          knownMistakes={known.mistakes}
          onSave={saveTrade}
          onDelete={
            editing.trade
              ? () => {
                  deleteTrade(editing.trade!.id);
                  setEditing(null);
                  setToast('Operación eliminada');
                }
              : undefined
          }
          onClose={() => setEditing(null)}
        />
      )}

      <Alerts />

      {shortcutsOpen && <Shortcuts onClose={() => setShortcutsOpen(false)} />}

      <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
        {toast && <Toast message={toast} onDone={() => setToast(null)} />}
      </div>
    </div>
  );
}
