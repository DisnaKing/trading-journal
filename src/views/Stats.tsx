import { useMemo } from 'react';
import { ChartColumn } from 'lucide-react';
import type { Currency } from '../types';
import { useLiveTrades, useStore } from '../store';
import {
  closedTrades,
  computeMetrics,
  durationPerformance,
  groupPerformance,
  maeMfeReport,
  mistakeCosts,
  rMultiple,
  tradeDay,
  weekdayPerformance,
} from '../lib/calc';
import { missedByStrategy } from '../lib/missed';
import { multiplierForTrade } from '../lib/instruments';
import { money, monthName, number as fmtNumber, percent, ratio } from '../lib/format';
import { BarList, WinRateBar } from '../components/Charts';
import { Empty } from '../components/ui';

const SESSION_LABEL: Record<string, string> = {
  asia: 'Asia',
  londres: 'Londres',
  ny: 'Nueva York',
  otra: 'Otra',
};

export function Stats({ currency, initialBalance }: { currency: Currency; initialBalance: number }) {
  const trades = useLiveTrades();
  const instruments = useStore((s) => s.db.instruments);
  const missedAll = useStore((s) => s.db.missedTrades);
  const activeAccountId = useStore((s) => s.activeAccountId);

  const closed = useMemo(() => closedTrades(trades), [trades]);
  const metrics = useMemo(() => computeMetrics(trades, initialBalance), [trades, initialBalance]);

  const bySymbol = useMemo(() => groupPerformance(trades, (t) => t.symbol), [trades]);
  const byStrategy = useMemo(
    () => groupPerformance(trades, (t) => t.strategy || 'Sin estrategia'),
    [trades]
  );
  const bySession = useMemo(
    () => groupPerformance(trades, (t) => SESSION_LABEL[t.session] || 'Otra'),
    [trades]
  );
  const byTag = useMemo(() => groupPerformance(trades, (t) => t.tags), [trades]);
  const byWeekday = useMemo(() => weekdayPerformance(trades), [trades]);
  const byDirection = useMemo(
    () => groupPerformance(trades, (t) => (t.direction === 'long' ? 'Largos' : 'Cortos')),
    [trades]
  );
  const byDuration = useMemo(() => durationPerformance(trades), [trades]);
  const byMistake = useMemo(() => mistakeCosts(trades), [trades]);
  const byEmotionBefore = useMemo(
    () => groupPerformance(trades, (t) => t.emotionBefore || ''),
    [trades]
  );
  const byEmotionAfter = useMemo(
    () => groupPerformance(trades, (t) => t.emotionAfter || ''),
    [trades]
  );
  const maeMfe = useMemo(
    () => maeMfeReport(trades, (trade) => multiplierForTrade(instruments, trade, trade.entryPrice)),
    [trades, instruments]
  );
  const missed = useMemo(
    () => missedAll.filter((t) => (activeAccountId ? t.accountId === activeAccountId : Boolean(t.accountId))),
    [missedAll, activeAccountId]
  );
  const missedStats = useMemo(() => missedByStrategy(missed), [missed]);

  // Resultado mes a mes, para ver la evolucion a lo largo del año.
  const byMonth = useMemo(() => {
    const map = new Map<string, { pnl: number; trades: number; wins: number }>();
    for (const trade of closed) {
      const key = tradeDay(trade).slice(0, 7);
      const entry = map.get(key) || { pnl: 0, trades: 0, wins: 0 };
      entry.pnl += trade.pnl;
      entry.trades++;
      if (trade.pnl > 0) entry.wins++;
      map.set(key, entry);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, value]) => {
        const [year, month] = key.split('-').map(Number);
        return {
          key: `${monthName(month - 1).slice(0, 3)} ${year}`,
          pnl: value.pnl,
          trades: value.trades,
          winRate: value.trades ? (value.wins / value.trades) * 100 : 0,
        };
      });
  }, [closed]);

  // Reparto de las operaciones por multiplo de R.
  const rBuckets = useMemo(() => {
    const buckets = [
      { key: 'Peor de −2R', test: (r: number) => r <= -2 },
      { key: '−2R a −1R', test: (r: number) => r > -2 && r <= -1 },
      { key: '−1R a 0', test: (r: number) => r > -1 && r < 0 },
      { key: '0 a 1R', test: (r: number) => r >= 0 && r < 1 },
      { key: '1R a 2R', test: (r: number) => r >= 1 && r < 2 },
      { key: '2R a 3R', test: (r: number) => r >= 2 && r < 3 },
      { key: 'Más de 3R', test: (r: number) => r >= 3 },
    ];
    const counts = buckets.map((b) => ({ key: b.key, count: 0 }));
    let withR = 0;
    for (const trade of closed) {
      const r = rMultiple(trade);
      if (r === null) continue;
      withR++;
      const index = buckets.findIndex((b) => b.test(r));
      if (index >= 0) counts[index].count++;
    }
    return { counts, withR };
  }, [closed]);

  // ¿Ejecutar bien el plan se traduce en mejores resultados?
  const byExecution = useMemo(() => {
    const map = new Map<number, { pnl: number; count: number; wins: number }>();
    for (const trade of closed) {
      if (!trade.execution) continue;
      const entry = map.get(trade.execution) || { pnl: 0, count: 0, wins: 0 };
      entry.pnl += trade.pnl;
      entry.count++;
      if (trade.pnl > 0) entry.wins++;
      map.set(trade.execution, entry);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([score, value]) => ({
        key: `${'★'.repeat(score)}${'☆'.repeat(5 - score)}`,
        pnl: value.pnl,
        trades: value.count,
        winRate: value.count ? (value.wins / value.count) * 100 : 0,
      }));
  }, [closed]);

  const byHour = useMemo(() => {
    const map = new Map<number, { pnl: number; count: number; wins: number }>();
    for (const trade of closed) {
      const hour = Number(trade.openedAt.slice(11, 13));
      if (!Number.isFinite(hour)) continue;
      const entry = map.get(hour) || { pnl: 0, count: 0, wins: 0 };
      entry.pnl += trade.pnl;
      entry.count++;
      if (trade.pnl > 0) entry.wins++;
      map.set(hour, entry);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([hour, value]) => ({
        key: `${String(hour).padStart(2, '0')}:00`,
        pnl: value.pnl,
        trades: value.count,
        winRate: value.count ? (value.wins / value.count) * 100 : 0,
      }));
  }, [closed]);

  if (closed.length === 0) {
    return (
      <div className="page">
        <Empty
          icon={<ChartColumn size={22} />}
          title="Sin datos que analizar todavía"
          text="En cuanto cierres unas cuantas operaciones aparecerá aquí el desglose por símbolo, estrategia, sesión, hora y día de la semana."
        />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="grid-stats">
        <div className="stat">
          <span className="stat-label">Esperanza matemática</span>
          <span className={`stat-value sm ${metrics.expectancy >= 0 ? 'pos' : 'neg'}`}>
            {money(metrics.expectancy, currency)}
          </span>
          <span className="stat-foot faint">de media por operación</span>
        </div>
        <div className="stat">
          <span className="stat-label">Ratio ganancia / pérdida</span>
          <span className="stat-value sm">{metrics.payoff ? fmtNumber(metrics.payoff, 2) : '—'}</span>
          <span className="stat-foot faint">
            {money(metrics.avgWin, currency, 0)} frente a {money(-metrics.avgLoss, currency, 0)}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">R media</span>
          <span className={`stat-value sm ${(metrics.avgR ?? 0) >= 0 ? 'pos' : 'neg'}`}>
            {metrics.avgR !== null ? `${fmtNumber(metrics.avgR, 2)} R` : '—'}
          </span>
          <span className="stat-foot faint">
            {rBuckets.withR} de {closed.length} operaciones con riesgo anotado
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Mejor / peor operación</span>
          <span className="stat-value sm">
            <span className="pos">{money(metrics.bestTrade, currency, 0)}</span>
            <span className="faint"> / </span>
            <span className="neg">{money(metrics.worstTrade, currency, 0)}</span>
          </span>
          <span className="stat-foot faint">Factor {ratio(metrics.profitFactor)}</span>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Reparto de resultados</h3>
          <span className="card-sub spacer">{closed.length} operaciones cerradas</span>
        </div>
        <WinRateBar wins={metrics.wins} losses={metrics.losses} breakeven={metrics.breakeven} />
      </div>

      <div className="split two">
        <Panel title="Por símbolo">
          <BarList rows={bySymbol} currency={currency} max={10} />
        </Panel>
        <Panel title="Por estrategia">
          <BarList rows={byStrategy} currency={currency} max={10} />
        </Panel>
        <Panel title="Por sesión de mercado">
          <BarList rows={bySession} currency={currency} max={4} />
        </Panel>
        <Panel title="Por día de la semana">
          <BarList rows={byWeekday} currency={currency} max={7} />
        </Panel>
        <Panel title="Largos frente a cortos">
          <BarList rows={byDirection} currency={currency} max={2} />
        </Panel>
        <Panel title="Por hora de entrada">
          <BarList rows={byHour} currency={currency} max={12} />
        </Panel>
        {byTag.length > 0 && (
          <Panel title="Por etiqueta">
            <BarList rows={byTag} currency={currency} max={10} />
          </Panel>
        )}
        {byExecution.length > 0 && (
          <Panel title="Resultado según la calidad de ejecución" sub="¿Ganas más cuando sigues tu plan?">
            <BarList rows={byExecution} currency={currency} max={5} />
          </Panel>
        )}
        <Panel title="Por duración" sub="Desde la apertura hasta el cierre">
          <BarList rows={byDuration} currency={currency} max={6} />
        </Panel>
        {byEmotionBefore.length > 0 && (
          <Panel title="Por emoción antes de entrar">
            <BarList rows={byEmotionBefore} currency={currency} max={10} />
          </Panel>
        )}
        {byEmotionAfter.length > 0 && (
          <Panel title="Por emoción después de salir">
            <BarList rows={byEmotionAfter} currency={currency} max={10} />
          </Panel>
        )}
        {byMistake.length > 0 && (
          <Panel title="Coste de cada error" sub="Pérdidas de las operaciones marcadas con ese error">
            <div>
              {byMistake.map((row) => (
                <div className="bar-row" key={row.key}>
                  <span className="label">{row.key}</span>
                  <span className="bar-track">
                    <span
                      className="bar-fill"
                      style={{
                        width: `${(row.cost / Math.max(...byMistake.map((m) => m.cost), 1)) * 100}%`,
                        background: 'var(--red)',
                      }}
                    />
                  </span>
                  <span className="value neg">{money(row.cost, currency, 0)}</span>
                  <span className="value faint" style={{ width: 90, fontSize: 11 }}>
                    {row.trades} ops
                    {row.avgR !== null ? ` · ${row.avgR.toFixed(2).replace('.', ',')} R` : ''}
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        )}
        {(maeMfe.withMae > 0 || maeMfe.withMfe > 0) && (
          <Panel title="MAE y MFE" sub="Para revisar si el stop y el objetivo están bien puestos">
            <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)', borderTop: 'none', paddingTop: 0 }}>
              <div className="mini-stat">
                <span className="k">MAE medio</span>
                <span className="v">{maeMfe.avgMaeR !== null ? `${fmtNumber(maeMfe.avgMaeR, 2)} R` : '—'}</span>
              </div>
              <div className="mini-stat">
                <span className="k">MFE medio</span>
                <span className="v">{maeMfe.avgMfeR !== null ? `${fmtNumber(maeMfe.avgMfeR, 2)} R` : '—'}</span>
              </div>
              <div className="mini-stat">
                <span className="k">MAE más allá del stop</span>
                <span className="v">{maeMfe.maeBeyondStop}</span>
              </div>
              <div className="mini-stat">
                <span className="k">Objetivo visto y no cobrado</span>
                <span className="v">{maeMfe.leftOnTable}</span>
              </div>
              <div className="mini-stat">
                <span className="k">Captura del MFE</span>
                <span className="v">
                  {maeMfe.captureRatio !== null ? `${(maeMfe.captureRatio * 100).toFixed(0)} %` : '—'}
                </span>
              </div>
            </div>
          </Panel>
        )}
        {missedStats.length > 0 && (
          <Panel title="Setups no tomados" sub="Por estrategia">
            <div>
              {missedStats.map((row) => (
                <div key={row.key} style={{ padding: '6px 0', borderBottom: '1px solid var(--border-soft)' }}>
                  <div style={{ fontSize: 13 }}>{row.key}</div>
                  <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>
                    {row.count} vistos · {row.hits} objetivo / {row.stops} stop
                    {row.avgR !== null ? ` · ${row.avgR.toFixed(2).replace('.', ',')} R` : ''}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}
        <Panel title="Mes a mes">
          <BarList rows={byMonth} currency={currency} max={12} />
        </Panel>
        <Panel title="Reparto por múltiplo de R" sub={rBuckets.withR ? undefined : 'Anota el riesgo de cada operación para ver esto'}>
          {rBuckets.withR > 0 ? (
            <RDistribution counts={rBuckets.counts} total={rBuckets.withR} />
          ) : (
            <span className="faint" style={{ fontSize: 12.5 }}>
              Aún no hay operaciones con riesgo anotado.
            </span>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        {sub && <span className="card-sub spacer">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

function RDistribution({ counts, total }: { counts: { key: string; count: number }[]; total: number }) {
  const max = Math.max(...counts.map((c) => c.count), 1);
  return (
    <div>
      {counts.map((bucket) => {
        const negative = bucket.key.includes('−');
        return (
          <div className="bar-row" key={bucket.key}>
            <span className="label">{bucket.key}</span>
            <span className="bar-track">
              <span
                className="bar-fill"
                style={{
                  width: `${(bucket.count / max) * 100}%`,
                  background: negative ? 'var(--red)' : 'var(--green)',
                }}
              />
            </span>
            <span className="value num">{bucket.count}</span>
            <span className="value faint num" style={{ width: 52 }}>
              {percent((bucket.count / total) * 100, 0).replace('+', '')}
            </span>
          </div>
        );
      })}
    </div>
  );
}
