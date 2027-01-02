import { Activity, CircleAlert, Flame, ListOrdered } from 'lucide-react';
import type { Account, Currency, Strategy, Trade } from '../types';
import { liveDayStatus } from '../lib/discipline';
import { money } from '../lib/format';

/** Foto de la jornada en curso: resultado, operaciones y cercanía a los límites. */
export function DayPanel({
  trades,
  strategies,
  account,
  currency,
}: {
  trades: Trade[];
  strategies: Strategy[];
  account: Account | null;
  currency: Currency;
}) {
  const status = liveDayStatus(trades, strategies, account);
  const hot = status.limits.some((l) => l.ratio >= 0.8);

  return (
    <div className="card">
      <div className="card-head">
        <h2>
          <Activity size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
          Jornada de hoy
        </h2>
        <span className="card-sub spacer">{account ? account.name : 'Todas las cuentas'}</span>
      </div>

      <div className="mini-stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)', borderTop: 'none', paddingTop: 0 }}>
        <div className="mini-stat">
          <span className="k">Resultado de hoy</span>
          <span className={`v ${status.pnl > 0 ? 'pos' : status.pnl < 0 ? 'neg' : ''}`}>
            {status.pnl > 0 ? '+' : ''}
            {money(status.pnl, currency)}
          </span>
        </div>
        <div className="mini-stat">
          <span className="k">
            <ListOrdered size={10} style={{ verticalAlign: 0 }} /> Operaciones
          </span>
          <span className="v">{status.trades}</span>
        </div>
        <div className="mini-stat">
          <span className="k">
            <Flame size={10} style={{ verticalAlign: 0 }} /> Pérdidas seguidas
          </span>
          <span className={`v ${status.consecutiveLosses > 0 ? 'neg' : ''}`}>{status.consecutiveLosses}</span>
        </div>
      </div>

      {status.limits.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
          {status.limits.map((limit) => (
            <div key={limit.key}>
              <div className="row" style={{ fontSize: 12, marginBottom: 4 }}>
                <span className="dim">{limit.label}</span>
                <span className={`spacer num ${limit.breached ? 'neg' : limit.ratio >= 0.8 ? 'warn' : ''}`}>
                  {limit.detail}
                </span>
              </div>
              <div
                role="meter"
                aria-label={limit.label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Math.min(100, Math.max(0, limit.ratio * 100)))}
                aria-valuetext={limit.detail}
                style={{
                  height: 6,
                  borderRadius: 99,
                  background: 'var(--surface-3)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, limit.ratio * 100))}%`,
                    height: '100%',
                    background: limit.breached ? 'var(--red)' : limit.ratio >= 0.8 ? 'var(--amber)' : 'var(--accent)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="faint" style={{ fontSize: 12.5, margin: '12px 0 0' }}>
          Asigna una estrategia con límites diarios para ver aquí cuánto te queda de margen.
        </p>
      )}

      {(status.warnings.length > 0 || hot) && status.warnings.length > 0 && (
        <div role="alert" style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {status.warnings.map((warning) => (
            <div key={warning} className="row" style={{ gap: 8, fontSize: 12.5, alignItems: 'flex-start' }}>
              <CircleAlert size={14} className="warn" style={{ flexShrink: 0, marginTop: 2 }} />
              <span className="warn">{warning}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
