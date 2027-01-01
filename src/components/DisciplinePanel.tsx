import { CircleAlert, ShieldCheck, Target, Zap } from 'lucide-react';
import type { Currency } from '../types';
import type { DisciplineReport } from '../lib/discipline';
import { gradeClass } from '../lib/discipline';
import { money } from '../lib/format';

/**
 * Cuánto de lo que haces se parece a lo que dijiste que ibas a hacer.
 * A la izquierda las dos cifras y los límites de riesgo; a la derecha
 * los pasos del plan ordenados de peor a mejor cumplidos.
 */
export function DisciplinePanel({
  report,
  currency,
  strategyName,
  onDefineStrategy,
}: {
  report: DisciplineReport;
  currency: Currency;
  strategyName: string | null;
  onDefineStrategy: () => void;
}) {
  if (report.tradesWithPlan === 0 && report.checks.length === 0) {
    return (
      <div className="card">
        <div className="card-head">
          <h2>
            <Target size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
            Disciplina
          </h2>
        </div>
        <div style={{ textAlign: 'center', padding: '20px 0' }}>
          <p className="faint" style={{ fontSize: 13, maxWidth: 460, margin: '0 auto 12px' }}>
            {strategyName
              ? `Registra operaciones con la estrategia "${strategyName}" y aquí verás qué porcentaje de tu plan estás siguiendo de verdad.`
              : 'Define una estrategia con sus pasos y sus límites de riesgo, asígnala a esta cuenta y aquí verás qué parte de tu plan cumples en cada operación.'}
          </p>
          {!strategyName && (
            <button className="btn btn-sm" onClick={onDefineStrategy}>
              <Target size={13} /> Definir estrategia
            </button>
          )}
        </div>
      </div>
    );
  }

  const worstSteps = report.steps.slice(0, 5);

  return (
    <div className="split main-side">
      {/* ------------------------- Cifras y riesgo ------------------------- */}
      <div className="card">
        <div className="card-head">
          <h2>
            <Target size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
            Disciplina
          </h2>
          {strategyName && <span className="card-sub spacer">{strategyName}</span>}
        </div>

        <div className="grid-stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 16 }}>
          <Score
            label="Plan seguido"
            icon={<Target size={13} />}
            value={report.planAverage}
            foot={`${report.perfectTrades} de ${report.tradesWithPlan} operaciones al 100 %`}
          />
          <Score
            label="Riesgo respetado"
            icon={<ShieldCheck size={13} />}
            value={report.riskScore}
            foot={
              report.checks.length
                ? `${report.checks.length} límite${report.checks.length === 1 ? '' : 's'} vigilado${
                    report.checks.length === 1 ? '' : 's'
                  }`
                : 'Sin límites configurados'
            }
          />
          <Score
            label="Disciplina global"
            icon={<Zap size={13} />}
            value={report.overall}
            foot={
              report.criticalMisses
                ? `${report.criticalMisses} operación${report.criticalMisses === 1 ? '' : 'es'} sin un paso crítico`
                : 'Ningún paso crítico saltado'
            }
            big
          />
        </div>

        {report.checks.length > 0 && (
          <>
            <span className="card-sub">Límites de riesgo</span>
            <div style={{ marginTop: 8 }}>
              {report.checks.map((check) => {
                const rate = (check.passed / check.total) * 100;
                return (
                  <div className="bar-row" key={check.key}>
                    <span className="label" style={{ width: 150 }} title={check.limit}>
                      {check.label}
                    </span>
                    <span className="bar-track">
                      <span
                        className="bar-fill"
                        style={{
                          width: `${rate}%`,
                          background: rate >= 85 ? 'var(--green)' : rate >= 65 ? 'var(--amber)' : 'var(--red)',
                        }}
                      />
                    </span>
                    <span className={`value ${gradeClass(rate)}`} style={{ width: 46 }}>
                      {Math.round(rate)} %
                    </span>
                    <span className="value faint" style={{ width: 96, fontSize: 11 }}>
                      {check.passed}/{check.total} {check.scope === 'jornada' ? 'días' : 'ops'}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* La comparación que de verdad duele: lo que cuesta saltarse el plan. */}
        {report.tradesWithoutPlan > 0 && (
          <div
            style={{
              marginTop: 16,
              paddingTop: 14,
              borderTop: '1px solid var(--border-soft)',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 12,
            }}
          >
            <div className="mini-stat">
              <span className="k">Siguiendo el plan</span>
              <span className={`v ${report.pnlWithPlan >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 17 }}>
                {report.pnlWithPlan > 0 ? '+' : ''}
                {money(report.pnlWithPlan, currency, 0)}
              </span>
              <span className="k">{report.tradesWithPlan - report.tradesWithoutPlan} operaciones</span>
            </div>
            <div className="mini-stat">
              <span className="k">Saltándote el plan</span>
              <span className={`v ${report.pnlWithoutPlan >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 17 }}>
                {report.pnlWithoutPlan > 0 ? '+' : ''}
                {money(report.pnlWithoutPlan, currency, 0)}
              </span>
              <span className="k">{report.tradesWithoutPlan} operaciones</span>
            </div>
          </div>
        )}
      </div>

      {/* --------------------------- Pasos del plan --------------------------- */}
      <div className="card">
        <div className="card-head">
          <h2>Pasos que más te saltas</h2>
        </div>

        {worstSteps.length === 0 ? (
          <span className="faint" style={{ fontSize: 12.5 }}>
            Esta estrategia no tiene pasos definidos.
          </span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {worstSteps.map((step) => (
              <div key={step.id}>
                <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
                  <span style={{ fontSize: 12.5, lineHeight: 1.45, flex: 1, minWidth: 0 }}>
                    {step.text}
                    {step.critical && (
                      <Zap size={11} className="warn" style={{ verticalAlign: -1, marginLeft: 5 }} />
                    )}
                  </span>
                  <span className={`spacer num ${gradeClass(step.rate)}`} style={{ fontWeight: 650, fontSize: 13 }}>
                    {Math.round(step.rate)} %
                  </span>
                </div>
                <div className="bar-track" style={{ marginTop: 5, height: 6 }}>
                  <span
                    className="bar-fill"
                    style={{
                      width: `${step.rate}%`,
                      background: step.rate >= 85 ? 'var(--green)' : step.rate >= 65 ? 'var(--amber)' : 'var(--red)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {report.criticalMisses > 0 && (
          <div
            className="row"
            style={{
              marginTop: 14,
              gap: 8,
              padding: '9px 11px',
              borderRadius: 'var(--radius-sm)',
              background: 'color-mix(in srgb, var(--red) 10%, transparent)',
              alignItems: 'flex-start',
            }}
          >
            <CircleAlert size={14} className="neg" style={{ flexShrink: 0, marginTop: 1 }} />
            <span className="neg" style={{ fontSize: 12, flex: 1, minWidth: 0 }}>
              En {report.criticalMisses} de {report.tradesWithPlan} operaciones faltó un paso marcado como
              crítico.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Score({
  label,
  icon,
  value,
  foot,
  big,
}: {
  label: string;
  icon: React.ReactNode;
  value: number | null;
  foot: string;
  big?: boolean;
}) {
  return (
    <div className="stat" style={big ? { borderColor: 'var(--border)' } : undefined}>
      <span className="stat-label">
        {icon} {label}
      </span>
      <span className={`stat-value ${big ? '' : 'sm'} ${gradeClass(value)}`}>
        {value === null ? '—' : `${Math.round(value)} %`}
      </span>
      <span className="stat-foot faint">{foot}</span>
    </div>
  );
}
