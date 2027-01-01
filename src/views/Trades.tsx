import { useMemo, useState } from 'react';
import { Download, ListOrdered, Plus, Search, Upload, X } from 'lucide-react';
import type { Currency, MissedTrade, Trade } from '../types';
import { useLiveTrades, useStore } from '../store';
import { computeMetrics, tradeDay } from '../lib/calc';
import { downloadText, tradesToCsv } from '../lib/exportCsv';
import { missedByStrategy } from '../lib/missed';
import { money, percent, ratio, shortDate, timeOnly } from '../lib/format';
import { TradesTable } from '../components/TradesTable';
import { Empty, Segmented } from '../components/ui';
import { CsvImport } from '../components/CsvImport';
import { MissedTradeForm, type MissedDraft } from '../components/MissedTradeForm';

type Outcome = 'todas' | 'ganadoras' | 'perdedoras' | 'abiertas';
type Tab = 'tomadas' | 'perdidas';

export function Trades({
  currency,
  initialBalance,
  onNewTrade,
  onEditTrade,
  onOpenTrade,
}: {
  currency: Currency;
  initialBalance: number;
  onNewTrade: () => void;
  onEditTrade: (trade: Trade) => void;
  onOpenTrade: (trade: Trade) => void;
}) {
  const trades = useLiveTrades();
  const accounts = useStore((s) => s.db.accounts);
  const missedAll = useStore((s) => s.db.missedTrades);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const addMissedTrade = useStore((s) => s.addMissedTrade);
  const updateMissedTrade = useStore((s) => s.updateMissedTrade);
  const deleteMissedTrade = useStore((s) => s.deleteMissedTrade);

  const [tab, setTab] = useState<Tab>('tomadas');
  const [query, setQuery] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('todas');
  const [strategy, setStrategy] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [importing, setImporting] = useState(false);
  const [editingMissed, setEditingMissed] = useState<MissedTrade | 'new' | null>(null);

  const missed = useMemo(
    () =>
      missedAll.filter((t) => (activeAccountId ? t.accountId === activeAccountId : Boolean(t.accountId))),
    [missedAll, activeAccountId]
  );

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
        const haystack = [trade.symbol, trade.strategy, trade.notes, ...trade.tags, ...(trade.mistakeTags || [])]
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
  const missedStats = useMemo(() => missedByStrategy(missed), [missed]);

  const exportCsv = () => {
    downloadText(`operaciones-${new Date().toISOString().slice(0, 10)}.csv`, tradesToCsv(filtered, accounts));
  };

  const saveMissed = (draft: MissedDraft) => {
    if (editingMissed && editingMissed !== 'new') updateMissedTrade(editingMissed.id, draft);
    else addMissedTrade(draft);
    setEditingMissed(null);
  };

  return (
    <div className="page">
      <div className="toolbar">
        <Segmented<Tab>
          label="Tipo de operaciones"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'tomadas', label: 'Tomadas' },
            { value: 'perdidas', label: `No tomadas (${missed.length})` },
          ]}
        />
      </div>

      {tab === 'tomadas' ? (
        <>
          <div className="toolbar">
            <div className="search">
              <Search size={14} />
              <input
                className="input"
                aria-label="Buscar operaciones"
                placeholder="Buscar por símbolo, estrategia, etiqueta o nota…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <select className="select" style={{ width: 'auto' }} aria-label="Filtrar por resultado" value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
              <option value="todas">Todas</option>
              <option value="ganadoras">Solo ganadoras</option>
              <option value="perdedoras">Solo perdedoras</option>
              <option value="abiertas">Solo abiertas</option>
            </select>

            <select className="select" style={{ width: 'auto' }} aria-label="Filtrar por estrategia" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
              <option value="">Cualquier estrategia</option>
              {strategies.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <input className="input" style={{ width: 'auto' }} type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" title="Desde" />
            <input className="input" style={{ width: 'auto' }} type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" title="Hasta" />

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
            <button className="btn" onClick={exportCsv} disabled={filtered.length === 0}>
              <Download size={14} /> Exportar CSV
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
                  <span className="stat-value sm">{metrics.total ? `${metrics.winRate.toFixed(1).replace('.', ',')} %` : '—'}</span>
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
                <Empty icon={<Search size={20} />} title="Ningún resultado" text="Prueba a ajustar los filtros o a limpiar la búsqueda." />
              ) : (
                <TradesTable
                  trades={filtered}
                  currency={currency}
                  onEdit={onEditTrade}
                  onOpen={onOpenTrade}
                  showAccount={!activeAccountId && accounts.length > 1}
                  accountName={accountName}
                />
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="toolbar">
            <span className="faint" style={{ fontSize: 12.5 }}>
              Setups que viste y no tomaste. No entran en el resultado de la cuenta.
            </span>
            <button className="btn btn-primary spacer" onClick={() => setEditingMissed('new')} disabled={accounts.length === 0}>
              <Plus size={14} /> Anotar setup
            </button>
          </div>

          {missedStats.length > 0 && (
            <div className="card">
              <div className="card-head">
                <h2>Por estrategia</h2>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <caption className="sr-only">Setups no tomados por estrategia</caption>
                  <thead>
                    <tr>
                      <th scope="col">Estrategia</th>
                      <th scope="col" className="right">Vistos</th>
                      <th scope="col" className="right">Habrían ganado</th>
                      <th scope="col" className="right">Habrían perdido</th>
                      <th scope="col" className="right">R media</th>
                      <th scope="col" className="right">R total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {missedStats.map((row) => (
                      <tr key={row.key}>
                        <td>{row.key}</td>
                        <td className="right num">{row.count}</td>
                        <td className="right num pos">{row.hits}</td>
                        <td className="right num neg">{row.stops}</td>
                        <td className="right num">{row.avgR !== null ? row.avgR.toFixed(2).replace('.', ',') : '—'}</td>
                        <td className={`right num ${row.totalR >= 0 ? 'pos' : 'neg'}`}>{row.totalR.toFixed(2).replace('.', ',')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {missed.length === 0 ? (
            <Empty
              icon={<ListOrdered size={22} />}
              title="Ningún setup no tomado"
              text="Anota las entradas que viste y dejaste pasar, para ver después si tu filtro te está ayudando o te está costando R."
              action={
                <button className="btn btn-primary" onClick={() => setEditingMissed('new')} disabled={accounts.length === 0}>
                  <Plus size={14} /> Anotar el primero
                </button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Setups vistos y no tomados</caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Símbolo</th>
                    <th scope="col">Dir.</th>
                    <th scope="col">Estrategia</th>
                    <th scope="col">Desenlace</th>
                    <th scope="col">Motivo</th>
                    <th scope="col">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...missed]
                    .sort((a, b) => b.seenAt.localeCompare(a.seenAt))
                    .map((item) => (
                      <tr key={item.id} onClick={() => setEditingMissed(item)} style={{ cursor: 'pointer' }}>
                        <td>
                          <button
                            type="button"
                            className="row-open"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingMissed(item);
                            }}
                          >
                            <span>{shortDate(item.seenAt.slice(0, 10))}</span>
                            <span className="faint" style={{ fontSize: 11 }}>
                              {timeOnly(item.seenAt)}
                            </span>
                            <span className="sr-only">
                              {item.symbol}, {shortDate(item.seenAt.slice(0, 10))}
                            </span>
                          </button>
                        </td>
                        <td>
                          <span className="sym">{item.symbol}</span>
                        </td>
                        <td>
                          <span className={item.direction === 'long' ? 'badge green' : 'badge red'}>
                            {item.direction === 'long' ? 'Largo' : 'Corto'}
                          </span>
                        </td>
                        <td className="dim">{item.strategy || '—'}</td>
                        <td className="dim">
                          {item.outcome === 'objetivo' ? 'Objetivo' : item.outcome === 'stop' ? 'Stop' : item.outcome === 'otro' ? 'Otro' : 'Sin definir'}
                        </td>
                        <td className="dim">{item.reason || '—'}</td>
                        <td>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingMissed(item);
                            }}
                          >
                            Editar
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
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

      {editingMissed && (
        <MissedTradeForm
          missed={editingMissed === 'new' ? undefined : editingMissed}
          accountId={editingMissed !== 'new' ? editingMissed.accountId : activeAccountId ?? accounts[0]?.id ?? null}
          accounts={accounts.filter((a) => !a.archived)}
          onSave={saveMissed}
          onDelete={
            editingMissed !== 'new'
              ? () => {
                  deleteMissedTrade(editingMissed.id);
                  setEditingMissed(null);
                }
              : undefined
          }
          onClose={() => setEditingMissed(null)}
        />
      )}
    </div>
  );
}
