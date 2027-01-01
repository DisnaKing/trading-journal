import { useState } from 'react';
import { ArrowLeft, Pencil, Trash2, Zap } from 'lucide-react';
import type { Currency } from '../types';
import { useStore } from '../store';
import { durationMinutes, excursionMoney, excursionR, rMultiple } from '../lib/calc';
import { planAdherence } from '../lib/discipline';
import { dateTime, duration, money, number as fmtNumber } from '../lib/format';
import { multiplierForTrade } from '../lib/instruments';
import { storage } from '../lib/storage';
import { Empty, Lightbox } from '../components/ui';

export function TradeDetail({
  id,
  currency,
  onEdit,
}: {
  id: string;
  currency: Currency;
  onEdit: (tradeId: string) => void;
}) {
  const trade = useStore((s) => s.db.trades.find((t) => t.id === id));
  const strategies = useStore((s) => s.db.strategies);
  const instruments = useStore((s) => s.db.instruments);
  const accounts = useStore((s) => s.db.accounts);
  const deleteTrade = useStore((s) => s.deleteTrade);
  const go = useStore((s) => s.go);
  const [zoom, setZoom] = useState<string | null>(null);

  if (!trade) {
    return (
      <div className="page">
        <Empty
          icon={<ArrowLeft size={20} />}
          title="Operación no encontrada"
          text="Puede que la hayas eliminado."
          action={
            <button className="btn" onClick={() => go({ name: 'trades' })}>
              Volver a operaciones
            </button>
          }
        />
      </div>
    );
  }

  const strategy = strategies.find((s) => s.id === trade.strategyId);
  const steps = strategy?.steps ?? [];
  const adherence = planAdherence(trade);
  const r = rMultiple(trade);
  const account = accounts.find((a) => a.id === trade.accountId);
  const moneyCurrency = account?.currency ?? currency;
  const mult = multiplierForTrade(instruments, trade, trade.entryPrice);
  const mae = excursionMoney(trade, trade.maePrice, mult, 'mae');
  const mfe = excursionMoney(trade, trade.mfePrice, mult, 'mfe');
  const maeR = excursionR(mae, trade.riskAmount);
  const mfeR = excursionR(mfe, trade.riskAmount);
  const back = trade.backtestId ? { name: 'backtest' as const, id: trade.backtestId } : { name: 'trades' as const };

  return (
    <div className="page">
      <div className="toolbar">
        <button className="btn btn-ghost btn-sm" onClick={() => go(back)}>
          <ArrowLeft size={14} /> Volver
        </button>
        <button className="btn btn-sm" onClick={() => onEdit(trade.id)}>
          <Pencil size={13} /> Editar
        </button>
        <button
          className="btn btn-danger btn-sm spacer"
          onClick={async () => {
            const ok = await storage.confirm({ message: '¿Eliminar esta operación?', detail: 'No se puede deshacer.' });
            if (ok) {
              deleteTrade(trade.id);
              go(back);
            }
          }}
        >
          <Trash2 size={13} /> Eliminar
        </button>
      </div>

      <div className="card">
        <div className="card-head">
          <h2 style={{ fontSize: 20 }}>
            <span className="sym">{trade.symbol}</span>{' '}
            <span className={trade.direction === 'long' ? 'badge green' : 'badge red'}>
              {trade.direction === 'long' ? 'Largo' : 'Corto'}
            </span>
          </h2>
          <span className="card-sub spacer">
            {account?.name ?? (trade.backtestId ? 'Backtesting' : '—')} · {trade.strategy || 'Sin estrategia'}
          </span>
        </div>

        <div className="grid-stats">
          <div className="stat">
            <span className="stat-label">Resultado</span>
            <span className={`stat-value sm ${!trade.closedAt ? 'faint' : trade.pnl >= 0 ? 'pos' : 'neg'}`}>
              {trade.closedAt ? `${trade.pnl > 0 ? '+' : ''}${money(trade.pnl, moneyCurrency)}` : 'Abierta'}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">R</span>
            <span className={`stat-value sm ${r === null ? 'faint' : r >= 0 ? 'pos' : 'neg'}`}>
              {r === null ? '—' : `${r > 0 ? '+' : ''}${fmtNumber(r, 2)} R`}
            </span>
            <span className="stat-foot faint">
              Riesgo {trade.riskAmount !== null ? money(trade.riskAmount, moneyCurrency) : 'sin anotar'}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">MAE / MFE</span>
            <span className="stat-value sm">
              {maeR !== null ? `${fmtNumber(maeR, 2)} R` : '—'}
              <span className="faint"> / </span>
              {mfeR !== null ? `${fmtNumber(mfeR, 2)} R` : '—'}
            </span>
            <span className="stat-foot faint">
              {mae !== null ? money(mae, moneyCurrency, 0) : '—'} en contra · {mfe !== null ? money(mfe, moneyCurrency, 0) : '—'} a favor
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Duración</span>
            <span className="stat-value sm">{duration(trade.openedAt, trade.closedAt)}</span>
            <span className="stat-foot faint">
              {durationMinutes(trade) !== null ? `${Math.round(durationMinutes(trade)!)} min` : 'Sigue abierta'}
            </span>
          </div>
        </div>

        <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="mini-stat">
            <span className="k">Entrada</span>
            <span className="v num">{fmtNumber(trade.entryPrice, 5).replace(/,?0+$/, '')}</span>
          </div>
          <div className="mini-stat">
            <span className="k">Salida</span>
            <span className="v num">{trade.exitPrice !== null ? fmtNumber(trade.exitPrice, 5).replace(/,?0+$/, '') : '—'}</span>
          </div>
          <div className="mini-stat">
            <span className="k">Stop / objetivo</span>
            <span className="v num">
              {trade.stopLoss !== null ? fmtNumber(trade.stopLoss, 5).replace(/,?0+$/, '') : '—'} /{' '}
              {trade.takeProfit !== null ? fmtNumber(trade.takeProfit, 5).replace(/,?0+$/, '') : '—'}
            </span>
          </div>
          <div className="mini-stat">
            <span className="k">Tamaño</span>
            <span className="v num">{fmtNumber(trade.quantity, 2).replace(/,00$/, '')}</span>
          </div>
        </div>
        <p className="faint" style={{ fontSize: 12, margin: '10px 0 0' }}>
          {dateTime(trade.openedAt)} → {trade.closedAt ? dateTime(trade.closedAt) : 'abierta'} · sesión {trade.session}
        </p>
      </div>

      {(trade.emotionBefore || trade.emotionAfter || trade.mistakeTags.length > 0 || trade.tags.length > 0) && (
        <div className="card">
          <div className="card-head">
            <h2>Psicología y contexto</h2>
          </div>
          <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(2, 1fr)', borderTop: 'none', paddingTop: 0 }}>
            <div className="mini-stat">
              <span className="k">Emoción antes</span>
              <span className="v">{trade.emotionBefore || '—'}</span>
            </div>
            <div className="mini-stat">
              <span className="k">Emoción después</span>
              <span className="v">{trade.emotionAfter || '—'}</span>
            </div>
          </div>
          {trade.tags.length > 0 && (
            <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
              {trade.tags.map((tag) => (
                <span className="tag" key={tag}>
                  {tag}
                </span>
              ))}
            </div>
          )}
          {trade.mistakeTags.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="faint" style={{ fontSize: 11, marginBottom: 6 }}>
                Errores
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                {trade.mistakeTags.map((tag) => (
                  <span className="badge amber" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {steps.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h2>Checklist seguida</h2>
            <span className="card-sub spacer">{adherence === null ? '—' : `${Math.round(adherence)} %`}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {steps.map((step) => {
              const done = trade.stepsFollowed.includes(step.id);
              return (
                <div
                  key={step.id}
                  className="checkbox"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: done ? 'var(--green-soft)' : 'var(--surface-2)',
                    border: '1px solid var(--border-soft)',
                  }}
                >
                  <span style={{ fontSize: 13 }}>
                    {done ? '✓' : '○'} {step.text}
                    {step.critical && <Zap size={11} className="warn" style={{ verticalAlign: -1, marginLeft: 6 }} />}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {trade.notes && (
        <div className="card">
          <div className="card-head">
            <h2>Notas</h2>
          </div>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>{trade.notes}</p>
        </div>
      )}

      {trade.images.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h2>Capturas</h2>
            <span className="card-sub spacer">{trade.images.length}</span>
          </div>
          <div className="trade-shots">
            {trade.images.map((src, index) => (
              <button key={src} className="trade-shot" onClick={() => setZoom(src)} type="button">
                <img src={src} alt={`Captura ${index + 1} de ${trade.symbol}`} />
              </button>
            ))}
          </div>
        </div>
      )}

      {zoom && <Lightbox src={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}
