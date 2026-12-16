import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Trade } from './types';
import { flushSave, useCurrency, useInitialBalance, useStore, type View } from './store';
import { Sidebar } from './components/Sidebar';
import { TradeForm, type TradeDraft } from './components/TradeForm';
import { Toast } from './components/ui';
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

const TITLES: Record<View['name'], string> = {
  dashboard: 'Resumen',
  trades: 'Operaciones',
  stats: 'Estadísticas',
  accounts: 'Cuentas',
  strategies: 'Estrategias',
  backtests: 'Backtesting',
  backtest: 'Sesión de backtesting',
  journals: 'Diario',
  journal: 'Entrada del diario',
  settings: 'Ajustes',
};

/** En qué vistas tiene sentido el selector de cuenta de la barra superior. */
const ACCOUNT_SCOPED: View['name'][] = ['dashboard', 'trades', 'stats'];

type Editing = { trade?: Trade; backtestId: string | null } | null;

export default function App() {
  const ready = useStore((s) => s.ready);
  const init = useStore((s) => s.init);
  const view = useStore((s) => s.view);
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
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('tj-theme') || 'dark';
    void init();
  }, [init]);

  // Al cerrar la ventana se escribe lo que quedara pendiente.
  useEffect(() => {
    window.addEventListener('beforeunload', flushSave);
    return () => window.removeEventListener('beforeunload', flushSave);
  }, []);

  // Cada seccion empieza por arriba, sin heredar el scroll de la anterior.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [view]);

  const backtestId = view.name === 'backtest' ? view.id : null;

  const openNewTrade = useCallback(() => {
    setEditing({ backtestId });
  }, [backtestId]);

  // Ctrl+N para registrar una operación sin soltar el teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (accounts.length || backtestId) openNewTrade();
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
      <Sidebar />

      <main className="main" ref={mainRef}>
        <div className="topbar">
          <div>
            <h1>{TITLES[view.name]}</h1>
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
              <div className="row wrap" style={{ gap: 6 }}>
                {accounts.length > 1 && (
                  <button
                    className={activeAccountId === null ? 'account-pill on' : 'account-pill'}
                    onClick={() => setActiveAccount(null)}
                  >
                    Todas
                  </button>
                )}
                {accounts
                  .filter((a) => !a.archived || a.id === activeAccountId)
                  .map((account) => (
                    <button
                      key={account.id}
                      className={activeAccountId === account.id ? 'account-pill on' : 'account-pill'}
                      onClick={() => setActiveAccount(account.id)}
                    >
                      <span className="dot" style={{ background: account.color }} />
                      {account.name}
                    </button>
                  ))}
              </div>
            )}

            {canAddTrade && (
              <button className="btn btn-primary" onClick={openNewTrade} title="Ctrl+N">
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
          />
        )}
        {view.name === 'stats' && <Stats currency={currency} initialBalance={initialBalance} />}
        {view.name === 'accounts' && <Accounts />}
        {view.name === 'strategies' && <Strategies />}
        {view.name === 'backtests' && <Backtests />}
        {view.name === 'backtest' && (
          <BacktestDetail
            id={view.id}
            onNewTrade={openNewTrade}
            onEditTrade={(trade) => setEditing({ trade, backtestId: view.id })}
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

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
