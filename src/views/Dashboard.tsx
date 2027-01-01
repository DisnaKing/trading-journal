import { useMemo, useState } from 'react';
import {
  Activity,
  CalendarDays,
  Flame,
  NotebookPen,
  Percent,
  Plus,
  Scale,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useLiveTrades, useStore } from '../store';
import { computeMetrics, dailyStats, type DayStat, equityCurve, groupPerformance, todayKey } from '../lib/calc';
import { computeDiscipline } from '../lib/discipline';
import { longDate, money, number as fmtNumber, percent, ratio } from '../lib/format';
import type { Currency } from '../types';
import { Calendar } from '../components/Calendar';
import { DisciplinePanel } from '../components/DisciplinePanel';
import { DayPanel } from '../components/DayPanel';
import { BarList, EquityChart, WinRateBar } from '../components/Charts';
import { TradeChip } from '../components/TradesTable';
import { Empty } from '../components/ui';
import { newBlock } from '../components/BlockEditor';

export function Dashboard({
  currency,
  initialBalance,
  onNewTrade,
}: {
  currency: Currency;
  initialBalance: number;
  onNewTrade: () => void;
}) {
  const trades = useLiveTrades();
  const accounts = useStore((s) => s.db.accounts);
  const addJournal = useStore((s) => s.addJournal);
  const journals = useStore((s) => s.db.journals);
  const preSessionTemplate = useStore((s) => s.db.settings.preSessionTemplate);
  const go = useStore((s) => s.go);
  const activeAccountId = useStore((s) => s.activeAccountId);

  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState<string>(todayKey());

  const metrics = useMemo(() => computeMetrics(trades, initialBalance), [trades, initialBalance]);
  const days = useMemo(() => dailyStats(trades, initialBalance), [trades, initialBalance]);
  const curve = useMemo(() => equityCurve(trades, initialBalance), [trades, initialBalance]);
  const bySymbol = useMemo(() => groupPerformance(trades, (t) => t.symbol), [trades]);

  const strategies = useStore((s) => s.db.strategies);
  const discipline = useMemo(
    () => computeDiscipline(trades, strategies, days),
    [trades, strategies, days]
  );

  // Con una cuenta seleccionada se nombra su estrategia; con todas, solo
  // si comparten la misma.
  const scopedAccounts = activeAccountId
    ? accounts.filter((a) => a.id === activeAccountId)
    : accounts.filter((a) => !a.archived);
  const strategyIds = [
    ...new Set([
      ...scopedAccounts.map((a) => a.strategyId).filter(Boolean),
      ...trades.map((t) => t.strategyId).filter(Boolean),
    ]),
  ];
  const strategyName =
    strategyIds.length === 1 ? strategies.find((s) => s.id === strategyIds[0])?.name ?? null : null;
  const dayAccount = activeAccountId ? accounts.find((a) => a.id === activeAccountId) ?? null : scopedAccounts.length === 1 ? scopedAccounts[0] : null;

  const dayStat = days.get(selectedDay);
  const dayTrades = trades
    .filter((t) => (t.closedAt || t.openedAt).slice(0, 10) === selectedDay)
    .sort((a, b) => a.openedAt.localeCompare(b.openedAt));

  const greenDays = [...days.values()].filter((d) => d.pnl > 0).length;
  const redDays = [...days.values()].filter((d) => d.pnl < 0).length;
  const bestDay = [...days.values()].reduce<DayStat | null>((best, d) => (!best || d.pnl > best.pnl ? d : best), null);
  const worstDay = [...days.values()].reduce<DayStat | null>((worst, d) => (!worst || d.pnl < worst.pnl ? d : worst), null);

  if (accounts.length === 0) {
    return (
      <div className="page">
        <Empty
          icon={<Wallet size={22} />}
          title="Empieza creando una cuenta"
          text="Añade tu primera cuenta de trading con su capital inicial. A partir de ahí podrás registrar operaciones y ver el calendario de resultados."
          action={
            <button className="btn btn-primary" onClick={() => go({ name: 'accounts' })}>
              <Plus size={14} /> Crear cuenta
            </button>
          }
        />
      </div>
    );
  }

  const writeJournalForDay = (day = selectedDay) => {
    const tradesOfDay = trades
      .filter((t) => (t.closedAt || t.openedAt).slice(0, 10) === day)
      .sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    const journal = addJournal({
      title: `Sesión del ${longDate(day)}`,
      date: day,
      accountId: activeAccountId,
      mood: null,
      tags: [],
      preSession: preSessionTemplate.map((item) => ({ ...item, done: false })),
      pinned: false,
      blocks: [
        newBlock('heading', { text: 'Cómo fue la sesión' }),
        newBlock('text'),
        newBlock('heading', { text: 'Qué hice bien / qué corregir' }),
        newBlock('checklist'),
        ...tradesOfDay.map((trade) => newBlock('trade', { tradeId: trade.id })),
      ],
    });
    go({ name: 'journal', id: journal.id });
  };

  return (
    <div className="page">
      <DayPanel trades={trades} strategies={strategies} account={dayAccount} currency={currency} />

      {(() => {
        const todayJournal = journals.find((j) => j.date === todayKey() && (!activeAccountId || j.accountId === activeAccountId || !j.accountId));
        const items = todayJournal?.preSession?.length ? todayJournal.preSession : preSessionTemplate;
        const done = items.filter((i) => i.done).length;
        return (
          <div className="card">
            <div className="card-head">
              <h2>Checklist previa de hoy</h2>
              <span className="card-sub spacer">
                {done}/{items.length}
              </span>
              <button
                className="btn btn-sm"
                onClick={() => {
                  if (todayJournal) go({ name: 'journal', id: todayJournal.id });
                  else writeJournalForDay(todayKey());
                }}
              >
                {todayJournal ? 'Abrir diario de hoy' : 'Crear diario de hoy'}
              </button>
            </div>
            <div className="row wrap" style={{ gap: 8 }}>
              {items.map((item) => (
                <span key={item.id} className={item.done ? 'badge green' : 'badge'}>
                  {item.done ? '✓' : '○'} {item.text}
                </span>
              ))}
            </div>
          </div>
        );
      })()}

      {/* ---------------------- Cifras principales ---------------------- */}
      <div className="grid-stats">
        <div className={`stat accent-line ${metrics.netPnl >= 0 ? 'pos-line' : 'neg-line'}`}>
          <span className="stat-label">
            {metrics.netPnl >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />} Resultado total
          </span>
          <span className={`stat-value ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}>
            {metrics.netPnl > 0 ? '+' : ''}
            {money(metrics.netPnl, currency)}
          </span>
          <span className={`stat-foot ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}>
            {percent(metrics.pctPnl)} sobre el capital inicial
          </span>
        </div>

        <div className="stat">
          <span className="stat-label">
            <Wallet size={13} /> Balance actual
          </span>
          <span className="stat-value">{money(metrics.balance, currency)}</span>
          <span className="stat-foot faint">Inicial {money(initialBalance, currency, 0)}</span>
        </div>

        <div className="stat">
          <span className="stat-label">
            <Target size={13} /> Acierto
          </span>
          <span className="stat-value">{metrics.total ? `${metrics.winRate.toFixed(1).replace('.', ',')} %` : '—'}</span>
          <span className="stat-foot faint">
            {metrics.wins}G / {metrics.losses}P de {metrics.total} operaciones
          </span>
        </div>

        <div className="stat">
          <span className="stat-label">
            <Scale size={13} /> Factor de beneficio
          </span>
          <span className={`stat-value ${metrics.profitFactor >= 1 ? 'pos' : 'neg'}`}>
            {metrics.total ? ratio(metrics.profitFactor) : '—'}
          </span>
          <span className="stat-foot faint">
            {metrics.avgR !== null ? `${fmtNumber(metrics.avgR, 2)} R de media` : 'Añade el riesgo para ver las R'}
          </span>
        </div>

        <div className="stat">
          <span className="stat-label">
            <Flame size={13} /> Racha actual
          </span>
          <span className={`stat-value ${metrics.currentStreak > 0 ? 'pos' : metrics.currentStreak < 0 ? 'neg' : ''}`}>
            {metrics.currentStreak === 0
              ? '—'
              : `${Math.abs(metrics.currentStreak)} ${metrics.currentStreak > 0 ? 'ganadas' : 'perdidas'}`}
          </span>
          <span className="stat-foot faint">
            Mejor racha {metrics.bestStreak} · peor {metrics.worstStreak}
          </span>
        </div>

        <div className="stat">
          <span className="stat-label">
            <Activity size={13} /> Máxima caída
          </span>
          <span className={`stat-value sm ${metrics.maxDrawdown > 0 ? 'neg' : ''}`}>
            {metrics.maxDrawdown > 0 ? `−${money(metrics.maxDrawdown, currency, 0)}` : '—'}
          </span>
          <span className="stat-foot faint">
            {metrics.maxDrawdownPct > 0 ? `${metrics.maxDrawdownPct.toFixed(1).replace('.', ',')} % desde máximos` : 'Sin caídas aún'}
          </span>
        </div>
      </div>

      {/* -------------------------- Calendario -------------------------- */}
      <Calendar
        year={cursor.year}
        month={cursor.month}
        stats={days}
        currency={currency}
        onSelectDay={setSelectedDay}
        onMonthChange={(year, month) => setCursor({ year, month })}
      />

      {/* ------------------- Curva y detalle del dia ------------------- */}
      <div className="split main-side">
        <div className="card">
          <div className="card-head">
            <h2>Curva de capital</h2>
            <span className="card-sub spacer">
              {greenDays} días verdes · {redDays} rojos
            </span>
          </div>
          <EquityChart points={curve} currency={currency} initialBalance={initialBalance} />
        </div>

        <div className="card">
          <div className="card-head">
            <h2>
              <CalendarDays size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
              {longDate(selectedDay)}
            </h2>
            <button className="btn btn-sm spacer" onClick={() => writeJournalForDay()} aria-label="Crear la entrada de journal de este día" title="Crear la entrada de journal de este día">
              <NotebookPen size={13} /> Journal
            </button>
          </div>

          {dayStat ? (
            <>
              <div className="row" style={{ gap: 18, marginBottom: 14 }}>
                <div className="mini-stat">
                  <span className="k">Resultado</span>
                  <span className={`v ${dayStat.pnl >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 20 }}>
                    {dayStat.pnl > 0 ? '+' : ''}
                    {money(dayStat.pnl, currency)}
                  </span>
                </div>
                <div className="mini-stat">
                  <span className="k">Sobre el balance del día</span>
                  <span className={`v ${dayStat.pct >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 20 }}>
                    {percent(dayStat.pct)}
                  </span>
                </div>
              </div>

              <WinRateBar
                wins={dayStat.wins}
                losses={dayStat.losses}
                breakeven={dayStat.trades - dayStat.wins - dayStat.losses}
              />

              <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {dayTrades.map((trade) => (
                  <TradeChip key={trade.id} trade={trade} currency={currency} />
                ))}
              </div>
            </>
          ) : (
            <div style={{ padding: '18px 0', textAlign: 'center' }}>
              <p className="faint" style={{ fontSize: 13 }}>
                Sin operaciones este día.
              </p>
              <button className="btn btn-sm" onClick={onNewTrade}>
                <Plus size={13} /> Registrar una
              </button>
            </div>
          )}
        </div>
      </div>

      {/* -------------------------- Disciplina -------------------------- */}
      <DisciplinePanel
        report={discipline}
        currency={currency}
        strategyName={strategyName}
        onDefineStrategy={() => go({ name: 'strategies' })}
      />

      {/* ------------------------- Por simbolo ------------------------- */}
      <div className="split two">
        <div className="card">
          <div className="card-head">
            <h2>Resultado por símbolo</h2>
          </div>
          <BarList rows={bySymbol} currency={currency} emptyText="Registra operaciones para ver el desglose" />
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Días destacados</h2>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <DayHighlight label="Mejor día" stat={bestDay} currency={currency} good />
            <DayHighlight label="Peor día" stat={worstDay} currency={currency} />
            <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <div className="mini-stat">
                <span className="k">Media por operación</span>
                <span className={`v ${metrics.expectancy >= 0 ? 'pos' : 'neg'}`}>
                  {metrics.total ? money(metrics.expectancy, currency) : '—'}
                </span>
              </div>
              <div className="mini-stat">
                <span className="k">Ganancia media</span>
                <span className="v pos">{metrics.wins ? money(metrics.avgWin, currency, 0) : '—'}</span>
              </div>
              <div className="mini-stat">
                <span className="k">Pérdida media</span>
                <span className="v neg">{metrics.losses ? money(-metrics.avgLoss, currency, 0) : '—'}</span>
              </div>
            </div>
            <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <div className="mini-stat">
                <span className="k">Comisiones pagadas</span>
                <span className="v">{money(metrics.totalFees, currency, 0)}</span>
              </div>
              <div className="mini-stat">
                <span className="k">Operaciones abiertas</span>
                <span className="v">{metrics.open}</span>
              </div>
              <div className="mini-stat">
                <span className="k">
                  <Percent size={10} style={{ verticalAlign: 0 }} /> Días verdes
                </span>
                <span className="v">
                  {greenDays + redDays > 0 ? `${((greenDays / (greenDays + redDays)) * 100).toFixed(0)} %` : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DayHighlight({
  label,
  stat,
  currency,
  good,
}: {
  label: string;
  stat: { day: string; pnl: number; pct: number; trades: number } | null;
  currency: Currency;
  good?: boolean;
}) {
  return (
    <div className="row" style={{ justifyContent: 'space-between' }}>
      <div>
        <div className="faint" style={{ fontSize: 11 }}>
          {label}
        </div>
        <div style={{ fontSize: 13 }}>{stat ? longDate(stat.day) : '—'}</div>
      </div>
      {stat && (
        <div style={{ textAlign: 'right' }}>
          <div className={`num ${good ? 'pos' : 'neg'}`} style={{ fontWeight: 650, fontSize: 15 }}>
            {stat.pnl > 0 ? '+' : ''}
            {money(stat.pnl, currency)}
          </div>
          <div className="faint num" style={{ fontSize: 11 }}>
            {percent(stat.pct)} · {stat.trades} ops
          </div>
        </div>
      )}
    </div>
  );
}
