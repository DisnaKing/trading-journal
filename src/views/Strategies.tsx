import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Target, Trash2, X, Zap } from 'lucide-react';
import { EMPTY_RISK_PLAN, type PlanStep, type RiskPlan, type Strategy } from '../types';
import { useStore } from '../store';
import { dailyStats } from '../lib/calc';
import { computeDiscipline, gradeClass } from '../lib/discipline';
import { uid } from '../lib/id';
import { storage } from '../lib/storage';
import { ColorPicker, Empty, Field, Modal, NumberInput, useNumberValidity } from '../components/ui';

const COLORS = ['#3d9bff', '#39ff14', '#ff6b6b', '#ffc14d', '#bf00ff', '#00e5ff', '#ff5ec4', '#ffd700'];

export function Strategies() {
  const strategies = useStore((s) => s.db.strategies);
  const accounts = useStore((s) => s.db.accounts);
  const trades = useStore((s) => s.db.trades);
  const addStrategy = useStore((s) => s.addStrategy);
  const updateStrategy = useStore((s) => s.updateStrategy);
  const deleteStrategy = useStore((s) => s.deleteStrategy);

  const [editing, setEditing] = useState<Strategy | 'new' | null>(null);

  const sorted = [...strategies].sort((a, b) => Number(a.archived) - Number(b.archived));

  return (
    <div className="page">
      <div className="toolbar">
        <span className="faint" style={{ fontSize: 12.5 }}>
          {strategies.length} estrategia{strategies.length === 1 ? '' : 's'} definida
          {strategies.length === 1 ? '' : 's'}
        </span>
        <button className="btn btn-primary spacer" onClick={() => setEditing('new')}>
          <Plus size={14} /> Nueva estrategia
        </button>
      </div>

      {strategies.length === 0 ? (
        <Empty
          icon={<Target size={22} />}
          title="Aún no has definido ninguna estrategia"
          text="Una estrategia son tus pasos de ejecución y tus límites de riesgo. Al asignarla a una cuenta, cada operación que registres te pedirá marcar los pasos que cumpliste, y el resumen te dirá qué porcentaje del plan estás siguiendo de verdad."
          action={
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              <Plus size={14} /> Definir la primera
            </button>
          }
        />
      ) : (
        <div className="account-grid">
          {sorted.map((strategy) => (
            <StrategyCard
              key={strategy.id}
              strategy={strategy}
              accountNames={accounts
                .filter((a) => a.strategyId === strategy.id || trades.some((t) => t.accountId === a.id && t.strategyId === strategy.id))
                .map((a) => a.name)}
              initialBalance={accounts
                .filter((a) => a.strategyId === strategy.id || trades.some((t) => t.accountId === a.id && t.strategyId === strategy.id))
                .reduce((sum, a) => sum + a.initialBalance, 0)}
              trades={trades}
              onEdit={() => setEditing(strategy)}
              onDelete={async () => {
                const used = accounts.filter((a) => a.strategyId === strategy.id).length;
                const usedTrades = trades.filter((t) => t.strategyId === strategy.id).length;
                const ok = await storage.confirm({
                  message: `¿Eliminar la estrategia "${strategy.name}"?`,
                  detail: used || usedTrades
                    ? `${used} cuenta(s) se quedarán sin estrategia por defecto. Las ${usedTrades} operaciones ya registradas conservan su porcentaje de seguimiento.`
                    : 'Las operaciones ya registradas conservan su porcentaje de seguimiento.',
                });
                if (ok) deleteStrategy(strategy.id);
              }}
            />
          ))}
        </div>
      )}

      {editing && (
        <StrategyForm
          strategy={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={(data) => {
            if (editing === 'new') addStrategy(data);
            else updateStrategy(editing.id, data);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function StrategyCard({
  strategy,
  accountNames,
  initialBalance,
  trades,
  onEdit,
  onDelete,
}: {
  strategy: Strategy;
  accountNames: string[];
  initialBalance: number;
  trades: Parameters<typeof computeDiscipline>[0];
  onEdit: () => void;
  onDelete: () => void;
}) {
  const own = useMemo(() => trades.filter((t) => t.strategyId === strategy.id), [trades, strategy.id]);

  // Los límites en porcentaje se miden sobre el balance del día, así que
  // hace falta el capital de las cuentas que usan esta estrategia.
  const report = useMemo(
    () => computeDiscipline(own, [strategy], dailyStats(own, initialBalance)),
    [own, strategy, initialBalance]
  );

  const limits = describeRisk(strategy.risk);

  return (
    <div className="account-card" style={{ ['--acc-color' as string]: strategy.color }}>
      <div className="row">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 7 }}>
            <span className="dot" style={{ background: strategy.color }} />
            <strong style={{ fontSize: 15 }}>{strategy.name}</strong>
          </div>
          <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}>
            {[strategy.markets, strategy.timeframe].filter(Boolean).join(' · ') || 'Sin mercados indicados'}
          </div>
        </div>
        <div className="row spacer" style={{ gap: 2 }}>
          <button className="btn btn-ghost btn-icon" onClick={onEdit} aria-label="Editar estrategia" title="Editar estrategia">
            <Pencil size={14} />
          </button>
          <button className="btn btn-ghost btn-icon" onClick={onDelete} aria-label="Eliminar estrategia" title="Eliminar estrategia">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {strategy.description && (
        <p className="dim" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6 }}>
          {strategy.description}
        </p>
      )}

      <div className="row wrap" style={{ gap: 5 }}>
        <span className="badge">{strategy.steps.length} pasos</span>
        {strategy.steps.some((s) => s.critical) && (
          <span className="badge amber">
            {strategy.steps.filter((s) => s.critical).length} críticos
          </span>
        )}
        {accountNames.length > 0 ? (
          accountNames.map((name) => (
            <span className="badge sky" key={name}>
              {name}
            </span>
          ))
        ) : (
          <span className="badge">Sin cuenta asignada</span>
        )}
      </div>

      {limits.length > 0 && (
        <ul
          className="faint"
          style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, lineHeight: 1.7, listStyle: 'square' }}
        >
          {limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      )}

      <div className="mini-stats">
        <div className="mini-stat">
          <span className="k">Operaciones</span>
          <span className="v">{own.length}</span>
        </div>
        <div className="mini-stat">
          <span className="k">Plan seguido</span>
          <span className={`v ${gradeClass(report.planAverage)}`}>
            {report.planAverage === null ? '—' : `${report.planAverage.toFixed(0)} %`}
          </span>
        </div>
        <div className="mini-stat">
          <span className="k">Riesgo respetado</span>
          <span className={`v ${gradeClass(report.riskScore)}`}>
            {report.riskScore === null ? '—' : `${report.riskScore.toFixed(0)} %`}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Resume el plan de riesgo en frases legibles. */
export function describeRisk(risk: RiskPlan): string[] {
  const lines: string[] = [];
  if (risk.maxRiskPerTradePct !== null) lines.push(`Riesgo máximo del ${risk.maxRiskPerTradePct} % por operación`);
  if (risk.maxRiskPerTradeAmount !== null) lines.push(`Riesgo máximo de ${risk.maxRiskPerTradeAmount} por operación`);
  if (risk.minRiskReward !== null) lines.push(`Objetivo mínimo de ${risk.minRiskReward}R`);
  if (risk.maxTradesPerDay !== null) lines.push(`Máximo ${risk.maxTradesPerDay} operaciones al día`);
  if (risk.maxDailyLossPct !== null) lines.push(`Parar el día al perder un ${risk.maxDailyLossPct} %`);
  if (risk.maxConsecutiveLosses !== null) lines.push(`Parar tras ${risk.maxConsecutiveLosses} pérdidas seguidas`);
  return lines;
}

/* ------------------------------ Formulario ------------------------------ */

function StrategyForm({
  strategy,
  onSave,
  onClose,
}: {
  strategy?: Strategy;
  onSave: (data: Omit<Strategy, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Omit<Strategy, 'id' | 'createdAt' | 'updatedAt'>>(() => ({
    name: strategy?.name ?? '',
    description: strategy?.description ?? '',
    markets: strategy?.markets ?? '',
    timeframe: strategy?.timeframe ?? '',
    steps: strategy?.steps ?? [{ id: uid('stp'), text: '', critical: false }],
    risk: strategy?.risk ?? { ...EMPTY_RISK_PLAN },
    color: strategy?.color ?? COLORS[0],
    archived: strategy?.archived ?? false,
  }));

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const setRisk = <K extends keyof RiskPlan>(key: K, value: RiskPlan[K]) =>
    setForm((f) => ({ ...f, risk: { ...f.risk, [key]: value } }));

  const setSteps = (steps: PlanStep[]) => set('steps', steps);

  const moveStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= form.steps.length) return;
    const next = [...form.steps];
    [next[index], next[target]] = [next[target], next[index]];
    setSteps(next);
  };

  const save = () => {
    // Los pasos vacíos no llegan a guardarse.
    onSave({ ...form, name: form.name.trim(), steps: form.steps.filter((s) => s.text.trim()) });
  };

  const { hasInvalid, Provider } = useNumberValidity();

  return (
    <Provider>
      <Modal
        wide
        title={strategy ? 'Editar estrategia' : 'Nueva estrategia'}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn btn-primary" onClick={save} disabled={!form.name.trim() || hasInvalid}>
              {strategy ? 'Guardar cambios' : 'Crear estrategia'}
            </button>
          </>
        }
      >
        <div className="form-section">
          <div className="form-grid">
            <Field label="Nombre">
              <input
                className="input"
                data-autofocus
                placeholder="Ruptura del rango asiático"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </Field>
            <Field label="Mercados">
              <input
                className="input"
                placeholder="NQ, EURUSD…"
                value={form.markets}
                onChange={(e) => set('markets', e.target.value)}
              />
            </Field>
            <Field label="Temporalidad">
              <input
                className="input"
                placeholder="5m, 1h…"
                value={form.timeframe}
                onChange={(e) => set('timeframe', e.target.value)}
              />
            </Field>
            <Field label="Color">
              <ColorPicker value={form.color} colors={COLORS} onChange={(color) => set('color', color)} />
            </Field>
          </div>

          <Field label="En qué consiste">
            <textarea
              className="textarea"
              style={{ minHeight: 62 }}
              placeholder="Describe la idea en un par de frases, como se la contarías a alguien."
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </Field>
        </div>

        {/* ------------------------- Pasos del plan ------------------------- */}
        <div className="form-section">
          <span className="form-section-title">Pasos de ejecución</span>
          <p className="faint" style={{ margin: '-4px 0 0', fontSize: 11.5, lineHeight: 1.6 }}>
            Esta es la lista que te saldrá al guardar cada operación. Marca como crítico lo que no
            deberías saltarte nunca: si falta uno, la operación cuenta como fuera de plan aunque el
            resto esté marcado.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {form.steps.map((step, index) => (
              <div className="row" key={step.id} style={{ gap: 6 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <button
                    className="btn btn-ghost btn-icon"
                    style={{ padding: 1 }}
                    onClick={() => moveStep(index, -1)}
                    aria-label={`Subir paso ${index + 1}`}
                    title={`Subir paso ${index + 1}`}
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    className="btn btn-ghost btn-icon"
                    style={{ padding: 1 }}
                    onClick={() => moveStep(index, 1)}
                    aria-label={`Bajar paso ${index + 1}`}
                    title={`Bajar paso ${index + 1}`}
                  >
                    <ArrowDown size={11} />
                  </button>
                </div>

                <input
                  className="input"
                  aria-label={`Texto del paso ${index + 1}`}
                  placeholder={`Paso ${index + 1}: qué compruebas antes de entrar`}
                  value={step.text}
                  onChange={(e) =>
                    setSteps(form.steps.map((s) => (s.id === step.id ? { ...s, text: e.target.value } : s)))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const next = [...form.steps];
                      next.splice(index + 1, 0, { id: uid('stp'), text: '', critical: false });
                      setSteps(next);
                    }
                  }}
                />

                <button
                  className={step.critical ? 'btn btn-sm' : 'btn btn-sm btn-ghost'}
                  style={step.critical ? { color: 'var(--amber)', borderColor: 'var(--amber)' } : undefined}
                  aria-label={step.critical ? 'Paso crítico' : 'Marcar como crítico'}
                  title={step.critical ? 'Paso crítico' : 'Marcar como crítico'}
                  aria-pressed={step.critical}
                  onClick={() =>
                    setSteps(form.steps.map((s) => (s.id === step.id ? { ...s, critical: !s.critical } : s)))
                  }
                >
                  <Zap size={12} />
                </button>

                <button
                  className="btn btn-ghost btn-icon"
                  onClick={() => setSteps(form.steps.filter((s) => s.id !== step.id))}
                  aria-label={`Quitar paso ${index + 1}`}
                  title={`Quitar paso ${index + 1}`}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>

          <button
            className="btn btn-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => setSteps([...form.steps, { id: uid('stp'), text: '', critical: false }])}
          >
            <Plus size={13} /> Añadir paso
          </button>
        </div>

        {/* ------------------------ Gestión del riesgo ------------------------ */}
        <div className="form-section">
          <span className="form-section-title">Gestión del riesgo</span>
          <p className="faint" style={{ margin: '-4px 0 0', fontSize: 11.5, lineHeight: 1.6 }}>
            Deja en blanco lo que no quieras controlar. Estos límites no se marcan a mano: se
            comprueban solos con los datos de cada operación.
          </p>

          <div className="form-grid">
            <Field label="Riesgo máximo por operación (%)" hint="Sobre el balance al empezar el día">
              <NumberInput
                kind="price"
                value={form.risk.maxRiskPerTradePct}
                onChange={(v) => setRisk('maxRiskPerTradePct', v)}
                placeholder="1"
              />
            </Field>
            <Field label="Riesgo máximo por operación (dinero)">
              <NumberInput
                kind="amount"
                value={form.risk.maxRiskPerTradeAmount}
                onChange={(v) => setRisk('maxRiskPerTradeAmount', v)}
                placeholder="200"
              />
            </Field>
            <Field label="Objetivo mínimo (R)" hint="Calculado con el stop y el objetivo">
              <NumberInput
                kind="price"
                value={form.risk.minRiskReward}
                onChange={(v) => setRisk('minRiskReward', v)}
                placeholder="2"
              />
            </Field>
            <Field label="Máximo de operaciones al día">
              <NumberInput
                kind="price"
                value={form.risk.maxTradesPerDay}
                onChange={(v) => setRisk('maxTradesPerDay', v)}
                placeholder="3"
              />
            </Field>
            <Field label="Pérdida máxima diaria (%)">
              <NumberInput
                kind="price"
                value={form.risk.maxDailyLossPct}
                onChange={(v) => setRisk('maxDailyLossPct', v)}
                placeholder="2"
              />
            </Field>
            <Field label="Parar tras N pérdidas seguidas">
              <NumberInput
                kind="price"
                value={form.risk.maxConsecutiveLosses}
                onChange={(v) => setRisk('maxConsecutiveLosses', v)}
                placeholder="2"
              />
            </Field>
          </div>
        </div>
      </Modal>
    </Provider>
  );
}
