import { useMemo, useState } from 'react';
import { ArrowLeft, FlaskConical, Pencil, Plus } from 'lucide-react';
import type { Trade } from '../types';
import { useStore } from '../store';
import { computeMetrics, equityCurve, groupPerformance, weekdayPerformance } from '../lib/calc';
import { money, number as fmtNumber, percent, ratio, shortDate } from '../lib/format';
import { BarList, EquityChart, WinRateBar } from '../components/Charts';
import { TradesTable } from '../components/TradesTable';
import { Empty } from '../components/ui';
import { BacktestForm } from './Backtests';

export function BacktestDetail({
  id,
  onNewTrade,
  onEditTrade,
  onOpenTrade,
}: {
  id: string;
  onNewTrade: () => void;
  onEditTrade: (trade: Trade) => void;
  onOpenTrade?: (trade: Trade) => void;
}) {
  const backtest = useStore((s) => s.db.backtests.find((b) => b.id === id));
  const allTrades = useStore((s) => s.db.trades);
  const updateBacktest = useStore((s) => s.updateBacktest);
  const go = useStore((s) => s.go);

  const [editing, setEditing] = useState(false);

  const trades = useMemo(() => allTrades.filter((t) => t.backtestId === id), [allTrades, id]);

  if (!backtest) {
    return (
      <div className="page">
        <Empty
          icon={<FlaskConical size={20} />}
          title="Sesión no encontrada"
          text="Puede que la hayas eliminado."
          action={
            <button className="btn" onClick={() => go({ name: 'backtests' })}>
              Volver
            </button>
          }
        />
      </div>
    );
  }

  const metrics = computeMetrics(trades, backtest.startingBalance);
  const curve = equityCurve(trades, backtest.startingBalance);
  const bySetup = groupPerformance(trades, (t) => t.strategy || 'Sin estrategia');
  const byWeekday = weekdayPerformance(trades);
  const currency = backtest.currency;

  return (
    <div className="page">
      <div className="toolbar">
        <button className="btn btn-ghost btn-sm" onClick={() => go({ name: 'backtests' })}>
          <ArrowLeft size={14} /> Sesiones
        </button>
        <button className="btn btn-sm" onClick={() => setEditing(true)}>
          <Pencil size={13} /> Editar sesión
        </button>
        <button className="btn btn-primary spacer" onClick={onNewTrade}>
          <Plus size={14} /> Añadir operación
        </button>
      </div>

      <div className="card">
        <div className="card-head">
          <h2 style={{ fontSize: 17 }}>{backtest.name}</h2>
          <span className="card-sub spacer">
            {[backtest.instrument, backtest.timeframe, backtest.strategy].filter(Boolean).join(' · ')}
            {backtest.periodFrom || backtest.periodTo
              ? ` · ${backtest.periodFrom ? shortDate(backtest.periodFrom) : '…'} — ${
                  backtest.periodTo ? shortDate(backtest.periodTo) : '…'
                }`
              : ''}
          </span>
        </div>

        {backtest.hypothesis && (
          <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--text-dim)', lineHeight: 1.65 }}>
            <strong style={{ color: 'var(--text)' }}>Hipótesis: </strong>
            {backtest.hypothesis}
          </p>
        )}

        <div className="grid-stats">
          <div className={`stat accent-line ${metrics.netPnl >= 0 ? 'pos-line' : 'neg-line'}`}>
            <span className="stat-label">Resultado</span>
            <span className={`stat-value sm ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}>
              {metrics.netPnl > 0 ? '+' : ''}
              {money(metrics.netPnl, currency)}
            </span>
            <span className={`stat-foot ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}>{percent(metrics.pctPnl)}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Operaciones</span>
            <span className="stat-value sm">{metrics.total}</span>
            <span className="stat-foot faint">
              {metrics.wins}G / {metrics.losses}P
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Acierto</span>
            <span className="stat-value sm">{metrics.total ? `${metrics.winRate.toFixed(1)} %` : '—'}</span>
            <span className="stat-foot faint">
              Payoff {metrics.payoff ? fmtNumber(metrics.payoff, 2) : '—'}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Factor de beneficio</span>
            <span className={`stat-value sm ${metrics.profitFactor >= 1 ? 'pos' : 'neg'}`}>
              {metrics.total ? ratio(metrics.profitFactor) : '—'}
            </span>
            <span className="stat-foot faint">
              {metrics.avgR !== null ? `${fmtNumber(metrics.avgR, 2)} R de media` : 'Sin datos de riesgo'}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Máxima caída</span>
            <span className={`stat-value sm ${metrics.maxDrawdown > 0 ? 'neg' : ''}`}>
              {metrics.maxDrawdown > 0 ? `−${money(metrics.maxDrawdown, currency, 0)}` : '—'}
            </span>
            <span className="stat-foot faint">
              {metrics.maxDrawdownPct > 0 ? `${metrics.maxDrawdownPct.toFixed(1)} %` : '—'}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Peor racha</span>
            <span className="stat-value sm">{metrics.worstStreak || '—'}</span>
            <span className="stat-foot faint">seguidas perdiendo</span>
          </div>
        </div>
      </div>

      {trades.length === 0 ? (
        <Empty
          icon={<FlaskConical size={20} />}
          title="Esta sesión aún no tiene operaciones"
          text="Añade cada operación que vayas encontrando al revisar el gráfico. No afectan a tus cuentas reales."
          action={
            <button className="btn btn-primary" onClick={onNewTrade}>
              <Plus size={14} /> Añadir la primera
            </button>
          }
        />
      ) : (
        <>
          <div className="split main-side">
            <div className="card">
              <div className="card-head">
                <h2>Curva de la prueba</h2>
              </div>
              <EquityChart points={curve} currency={currency} initialBalance={backtest.startingBalance} />
            </div>
            <div className="card">
              <div className="card-head">
                <h2>Reparto</h2>
              </div>
              <WinRateBar wins={metrics.wins} losses={metrics.losses} breakeven={metrics.breakeven} />
              <div style={{ marginTop: 16 }}>
                <span className="card-sub">Por día de la semana</span>
                <div style={{ marginTop: 6 }}>
                  <BarList rows={byWeekday} currency={currency} max={7} />
                </div>
              </div>
            </div>
          </div>

          {bySetup.length > 1 && (
            <div className="card">
              <div className="card-head">
                <h2>Resultado por estrategia</h2>
              </div>
              <BarList rows={bySetup} currency={currency} />
            </div>
          )}

          <TradesTable trades={trades} currency={currency} onEdit={onEditTrade} onOpen={onOpenTrade} caption="Operaciones de la sesión de backtesting" />
        </>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Conclusiones</h2>
          <span className="card-sub spacer">Se guarda solo</span>
        </div>
        <textarea
          className="textarea"
          aria-label="Conclusiones de la sesión"
          style={{ minHeight: 110 }}
          placeholder="¿Merece la pena llevar esta estrategia a real? ¿Qué ajustarías? ¿En qué condiciones falla?"
          value={backtest.conclusion}
          onChange={(e) => updateBacktest(backtest.id, { conclusion: e.target.value })}
        />
      </div>

      {editing && (
        <BacktestForm
          backtest={backtest}
          onClose={() => setEditing(false)}
          onSave={(data) => {
            updateBacktest(backtest.id, data);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}
