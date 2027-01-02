import { useState } from 'react';
import { FlaskConical, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Backtest, BacktestStatus, Currency } from '../types';
import { useStore } from '../store';
import { computeMetrics } from '../lib/calc';
import { money, percent, ratio, shortDate } from '../lib/format';
import { storage } from '../lib/storage';
import { Empty, Field, Modal, NumberInput, useNumberValidity } from '../components/ui';

const STATUS: { value: BacktestStatus; label: string; badge: string }[] = [
  { value: 'en-curso', label: 'En curso', badge: 'badge amber' },
  { value: 'completada', label: 'Completada', badge: 'badge green' },
  { value: 'archivada', label: 'Archivada', badge: 'badge' },
];

export function Backtests() {
  const backtests = useStore((s) => s.db.backtests);
  const trades = useStore((s) => s.db.trades);
  const addBacktest = useStore((s) => s.addBacktest);
  const updateBacktest = useStore((s) => s.updateBacktest);
  const deleteBacktest = useStore((s) => s.deleteBacktest);
  const go = useStore((s) => s.go);

  const [editing, setEditing] = useState<Backtest | 'new' | null>(null);

  const sorted = [...backtests].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="page">
      <div className="toolbar">
        <span className="faint" style={{ fontSize: 12.5 }}>
          {backtests.length} sesión{backtests.length === 1 ? '' : 'es'} de backtesting
        </span>
        <button className="btn btn-primary spacer" onClick={() => setEditing('new')}>
          <Plus size={14} /> Nueva sesión
        </button>
      </div>

      {backtests.length === 0 ? (
        <Empty
          icon={<FlaskConical size={22} />}
          title="Sin sesiones de backtesting"
          text="Crea una sesión por cada estrategia o periodo que quieras probar. Sus operaciones se guardan aparte y no afectan al resultado de tus cuentas reales."
          action={
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              <Plus size={14} /> Crear sesión
            </button>
          }
        />
      ) : (
        <div className="account-grid">
          {sorted.map((backtest) => {
            const own = trades.filter((t) => t.backtestId === backtest.id);
            const metrics = computeMetrics(own, backtest.startingBalance);
            const status = STATUS.find((s) => s.value === backtest.status)!;

            return (
              <div
                key={backtest.id}
                className="account-card"
                style={{ ['--acc-color' as string]: metrics.netPnl >= 0 ? 'var(--green)' : 'var(--red)' }}
              >
                <div className="row">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 7 }}>
                      <strong style={{ fontSize: 15 }}>{backtest.name}</strong>
                      <span className={status.badge}>{status.label}</span>
                    </div>
                    <div className="faint" style={{ fontSize: 11.5, marginTop: 2 }}>
                      {[backtest.instrument, backtest.timeframe, backtest.strategy].filter(Boolean).join(' · ') || 'Sin detalles'}
                    </div>
                  </div>
                  <div className="row spacer" style={{ gap: 2 }}>
                    <button className="btn btn-ghost btn-icon" onClick={() => setEditing(backtest)} aria-label={`Editar ${backtest.name}`} title={`Editar ${backtest.name}`}>
                      <Pencil size={14} />
                    </button>
                    <button
                      className="btn btn-ghost btn-icon"
                      aria-label={`Eliminar ${backtest.name}`}
                      title={`Eliminar ${backtest.name}`}
                      onClick={async () => {
                        const ok = await storage.confirm({
                          message: `¿Eliminar la sesión "${backtest.name}"?`,
                          detail: `Se borrarán sus ${own.length} operaciones de prueba.`,
                        });
                        if (ok) deleteBacktest(backtest.id);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {(backtest.periodFrom || backtest.periodTo) && (
                  <div className="faint" style={{ fontSize: 11.5 }}>
                    Periodo: {backtest.periodFrom ? shortDate(backtest.periodFrom) : '…'} —{' '}
                    {backtest.periodTo ? shortDate(backtest.periodTo) : '…'}
                  </div>
                )}

                <div className="row" style={{ alignItems: 'flex-end' }}>
                  <div>
                    <div className="faint" style={{ fontSize: 11 }}>
                      Resultado
                    </div>
                    <div
                      className={`num ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`}
                      style={{ fontSize: 22, fontWeight: 680, letterSpacing: '-0.02em' }}
                    >
                      {metrics.netPnl > 0 ? '+' : ''}
                      {money(metrics.netPnl, backtest.currency)}
                    </div>
                  </div>
                  <div className="spacer" style={{ textAlign: 'right' }}>
                    <div className={`num ${metrics.netPnl >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 650 }}>
                      {percent(metrics.pctPnl)}
                    </div>
                    <div className="faint num" style={{ fontSize: 11.5 }}>
                      sobre {money(backtest.startingBalance, backtest.currency, 0)}
                    </div>
                  </div>
                </div>

                <div className="mini-stats">
                  <div className="mini-stat">
                    <span className="k">Operaciones</span>
                    <span className="v">{metrics.total}</span>
                  </div>
                  <div className="mini-stat">
                    <span className="k">Acierto</span>
                    <span className="v">{metrics.total ? `${metrics.winRate.toFixed(0)} %` : '—'}</span>
                  </div>
                  <div className="mini-stat">
                    <span className="k">Factor</span>
                    <span className="v">{metrics.total ? ratio(metrics.profitFactor) : '—'}</span>
                  </div>
                </div>

                <button className="btn btn-sm" onClick={() => go({ name: 'backtest', id: backtest.id })}>
                  Abrir sesión
                </button>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <BacktestForm
          backtest={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={(data) => {
            if (editing === 'new') {
              const created = addBacktest(data);
              setEditing(null);
              go({ name: 'backtest', id: created.id });
            } else {
              updateBacktest(editing.id, data);
              setEditing(null);
            }
          }}
        />
      )}
    </div>
  );
}

export function BacktestForm({
  backtest,
  onSave,
  onClose,
}: {
  backtest?: Backtest;
  onSave: (data: Omit<Backtest, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Omit<Backtest, 'id' | 'createdAt' | 'updatedAt'>>(() => ({
    name: backtest?.name ?? '',
    strategy: backtest?.strategy ?? '',
    instrument: backtest?.instrument ?? '',
    timeframe: backtest?.timeframe ?? '',
    periodFrom: backtest?.periodFrom ?? null,
    periodTo: backtest?.periodTo ?? null,
    startingBalance: backtest?.startingBalance ?? 10000,
    currency: backtest?.currency ?? 'EUR',
    riskPerTrade: backtest?.riskPerTrade ?? 1,
    status: backtest?.status ?? 'en-curso',
    hypothesis: backtest?.hypothesis ?? '',
    conclusion: backtest?.conclusion ?? '',
  }));

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const { hasInvalid, Provider } = useNumberValidity();

  return (
    <Provider>
      <Modal
        title={backtest ? 'Editar sesión' : 'Nueva sesión de backtesting'}
        onClose={onClose}
        footer={
          <>
            <button className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn btn-primary" onClick={() => onSave(form)} disabled={!form.name.trim() || hasInvalid}>
              {backtest ? 'Guardar' : 'Crear sesión'}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <Field label="Nombre de la sesión">
            <input
              className="input"
              data-autofocus
              placeholder="Breakout NQ — septiembre"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
            />
          </Field>
          <Field label="Estrategia">
            <input
              className="input"
              placeholder="Ruptura de rango asiático"
              value={form.strategy}
              onChange={(e) => set('strategy', e.target.value)}
            />
          </Field>
          <Field label="Instrumento">
            <input
              className="input"
              placeholder="NQ, EURUSD…"
              value={form.instrument}
              onChange={(e) => set('instrument', e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Temporalidad">
            <input
              className="input"
              placeholder="5m, 1h, diario…"
              value={form.timeframe}
              onChange={(e) => set('timeframe', e.target.value)}
            />
          </Field>
          <Field label="Desde">
            <input
              className="input"
              type="date"
              value={form.periodFrom ?? ''}
              onChange={(e) => set('periodFrom', e.target.value || null)}
            />
          </Field>
          <Field label="Hasta">
            <input
              className="input"
              type="date"
              value={form.periodTo ?? ''}
              onChange={(e) => set('periodTo', e.target.value || null)}
            />
          </Field>
          <Field label="Capital de partida">
            <NumberInput kind="amount" value={form.startingBalance} onChange={(v) => set('startingBalance', v ?? 0)} />
          </Field>
          <Field label="Moneda">
            <select
              className="select"
              value={form.currency}
              onChange={(e) => set('currency', e.target.value as Currency)}
            >
              <option value="EUR">Euro (€)</option>
              <option value="USD">Dólar ($)</option>
              <option value="GBP">Libra (£)</option>
            </select>
          </Field>
          <Field label="Riesgo por operación (%)">
            <NumberInput kind="price" value={form.riskPerTrade} onChange={(v) => set('riskPerTrade', v)} />
          </Field>
          <Field label="Estado">
            <select
              className="select"
              value={form.status}
              onChange={(e) => set('status', e.target.value as BacktestStatus)}
            >
              {STATUS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Hipótesis" hint="Qué quieres comprobar con esta prueba">
          <textarea
            className="textarea"
            style={{ minHeight: 64 }}
            placeholder="Si entro en la ruptura del rango de Asia con stop al otro lado…"
            value={form.hypothesis}
            onChange={(e) => set('hypothesis', e.target.value)}
          />
        </Field>
      </Modal>
    </Provider>
  );
}
