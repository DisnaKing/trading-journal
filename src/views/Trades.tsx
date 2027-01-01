import { useMemo, useState } from 'react';
import { ListOrdered, Plus, Search, Upload, X } from 'lucide-react';
import type { Currency, Trade } from '../types';
import { useLiveTrades, useStore } from '../store';
import { computeMetrics, tradeDay } from '../lib/calc';
import { money, percent, ratio } from '../lib/format';
import { TradesTable } from '../components/TradesTable';
import { Empty } from '../components/ui';
import { CsvImport } from '../components/CsvImport';

type Outcome = 'todas' | 'ganadoras' | 'perdedoras' | 'abiertas';

export function Trades({
  currency,
  initialBalance,
  onNewTrade,
  onEditTrade,
}: {
  currency: Currency;
  initialBalance: number;
  onNewTrade: () => void;
  onEditTrade: (trade: Trade) => void;
}) {
  const trades = useLiveTrades();
  const accounts = useStore((s) => s.db.accounts);
  const activeAccountId = useStore((s) => s.activeAccountId);

  const [query, setQuery] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('todas');
  const [strategy, setStrategy] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [importing, setImporting] = useState(false);

  const strategies = useMemo(
    () => [...new Set(trades.map((t) => t.strategy).filter(Boolean))].sort(),
    [trades]
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return trades.filter((trade) => {
      if (strategy && trade.strategy !== strategy) return false;

      if (outcome === 'ganadoras' && !(trade.closedAt && trade.pnl > 0)) return false;
      if (outcome === 'perdedoras' && !(trade.closedAt && trade.pnl < 0)) return false;
      if (outcome === 'abiertas' && trade.closedAt) return false;

      const day = tradeDay(trade);
      if (from && day < from) return false;
      if (to && day > to) return false;

      if (needle) {
        const haystack = [trade.symbol, trade.strategy, trade.notes, ...trade.tags]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [trades, query, outcome, strategy, from, to]);

  const metrics = computeMetrics(filtered, initialBalance);
  const hasFilters = Boolean(query || strategy || from || to || outcome !== 'todas');

  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? '—';

  return (
    <div className="page">
      <div className="toolbar">
        <div className="search">
          <Search size={14} />
          <input
            className="input"
            placeholder="Buscar por símbolo, estrategia, etiqueta o nota…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <select className="select" style={{ width: 'auto' }} value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
          <option value="todas">Todas</option>
          <option value="ganadoras">Solo ganadoras</option>
          <option value="perdedoras">Solo perdedoras</option>
          <option value="abiertas">Solo abiertas</option>
        </select>

        <select className="select" style={{ width: 'auto' }} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
          <option value="">Cualquier estrategia</option>
          {strategies.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <input className="input" style={{ width: 'auto' }} type="date" value={from} onChange={(e) => setFrom(e.target.value)} title="Desde" />
        <input className="input" style={{ width: 'auto' }} type="date" value={to} onChange={(e) => setTo(e.target.value)} title="Hasta" />

        {hasFilters && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setQuery('');
              setOutcome('todas');
              setStrategy('');
              setFrom('');
              setTo('');
            }}
          >
            <X size={13} /> Limpiar
          </button>
        )}

        <button className="btn spacer" onClick={() => setImporting(true)} disabled={accounts.length === 0}>
          <Upload size={14} /> Importar CSV
        </button>
        <button className="btn btn-primary" onClick={onNewTrade}>
          <Plus size={14} /> Nueva operación
        </button>
      </div>

      {trades.length === 0 ? (
        <Empty
          icon={<ListOrdered size={22} />}
          title="Aún no has registrado operaciones"
          text="Cada operación que añadas alimenta el calendario, la curva de capital y las estadísticas del resumen."
          action={
            <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
              <button className="btn btn-primary" onClick={onNewTrade}>
                <Plus size={14} /> Registrar la primera
              </button>
              <button className="btn" onClick={() => setImporting(true)} disabled={accounts.length === 0}>
                <Upload size={14} /> Importar CSV
              </button>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid-stats">
            <div className="stat">
              <span className="stat-label">Operaciones mostradas</span>
              <span className="stat-value sm">{filtered.length}</span>
              <span className="stat-foot faint">de {trades.length} en total</span>
            </div>
            <div className="stat">
              <span className="stat-label">Resultado</span>
              <span className={`stat-value sm ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}>
                {metrics.netPnl > 0 ? '+' : ''}
                {money(metrics.netPnl, currency)}
              </span>
              <span className={`stat-foot ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}>{percent(metrics.pctPnl)}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Acierto</span>
              <span className="stat-value sm">{metrics.total ? `${metrics.winRate.toFixed(1)} %` : '—'}</span>
              <span className="stat-foot faint">
                {metrics.wins}G / {metrics.losses}P
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">Factor de beneficio</span>
              <span className={`stat-value sm ${metrics.profitFactor >= 1 ? 'pos' : 'neg'}`}>
                {metrics.total ? ratio(metrics.profitFactor) : '—'}
              </span>
              <span className="stat-foot faint">
                Media {metrics.total ? money(metrics.expectancy, currency, 0) : '—'} por operación
              </span>
            </div>
          </div>

          {filtered.length === 0 ? (
            <Empty
              icon={<Search size={20} />}
              title="Ningún resultado"
              text="Prueba a ajustar los filtros o a limpiar la búsqueda."
            />
          ) : (
            <TradesTable
              trades={filtered}
              currency={currency}
              onEdit={onEditTrade}
              showAccount={!activeAccountId && accounts.length > 1}
              accountName={accountName}
            />
          )}
        </>
      )}

      {importing && (
        <CsvImport
          accounts={accounts.filter((a) => !a.archived)}
          defaultAccountId={activeAccountId}
          onClose={() => setImporting(false)}
          onDone={() => setImporting(false)}
        />
      )}
    </div>
  );
}
