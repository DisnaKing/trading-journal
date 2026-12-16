import { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, CircleAlert, Target, Trash2, Zap } from 'lucide-react';
import type { Account, Currency, Direction, MarketSession, Trade } from '../types';
import { computePnl } from '../lib/calc';
import { gradeClass, plannedRiskReward } from '../lib/discipline';
import { money, number as fmtNumber } from '../lib/format';
import { nowLocalInput } from '../lib/id';
import { storage } from '../lib/storage';
import { useStore } from '../store';
import { closesBeforeOpening, tradeWarnings } from '../lib/validate';
import { Field, ImageDrop, Lightbox, Modal, NumberInput, Rating, Segmented, TagInput, Thumbs, useNumberValidity, usePasteImages } from './ui';

export type TradeDraft = Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>;

const SESSIONS: { value: MarketSession; label: string }[] = [
  { value: 'asia', label: 'Asia' },
  { value: 'londres', label: 'Londres' },
  { value: 'ny', label: 'Nueva York' },
  { value: 'otra', label: 'Otra' },
];

function emptyDraft(accountId: string | null, backtestId: string | null): TradeDraft {
  return {
    accountId,
    backtestId,
    symbol: '',
    direction: 'long',
    openedAt: nowLocalInput(),
    closedAt: nowLocalInput(),
    quantity: 1,
    entryPrice: 0,
    exitPrice: null,
    stopLoss: null,
    takeProfit: null,
    pnl: 0,
    fees: 0,
    riskAmount: null,
    strategy: '',
    strategyId: null,
    stepsFollowed: [],
    stepsTotal: 0,
    session: 'londres',
    tags: [],
    execution: null,
    notes: '',
    images: [],
  };
}

export function TradeForm({
  trade,
  accountId,
  backtestId,
  accounts,
  currency,
  knownSymbols,
  knownStrategies,
  knownTags,
  onSave,
  onDelete,
  onClose,
}: {
  trade?: Trade;
  accountId: string | null;
  backtestId: string | null;
  accounts: Account[];
  currency: Currency;
  knownSymbols: string[];
  knownStrategies: string[];
  knownTags: string[];
  onSave: (draft: TradeDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<TradeDraft>(() =>
    trade ? { ...trade } : emptyDraft(accountId, backtestId)
  );
  // En una operación nueva el resultado se recalcula solo a partir de los
  // precios; al editar una ya guardada se respeta lo que hubiera, para no
  // pisar un importe que venga del broker.
  const [pnlManual, setPnlManual] = useState(() => Boolean(trade));
  const [stillOpen, setStillOpen] = useState(() => (trade ? !trade.closedAt : false));
  const [zoom, setZoom] = useState<string | null>(null);

  // La estrategia sale de la cuenta: una cuenta, una estrategia.
  const strategies = useStore((s) => s.db.strategies);
  const account = accounts.find((a) => a.id === draft.accountId);
  const strategy = strategies.find((s) => s.id === account?.strategyId) ?? null;
  const steps = strategy?.steps ?? [];

  // Si se cambia de cuenta, el plan que se estaba marcando ya no vale.
  const lastStrategyId = useRef(strategy?.id ?? null);
  useEffect(() => {
    const current = strategy?.id ?? null;
    if (current === lastStrategyId.current) return;
    lastStrategyId.current = current;
    setDraft((d) => ({ ...d, stepsFollowed: [], stepsTotal: strategy?.steps.length ?? 0 }));
  }, [strategy]);

  const toggleStep = (id: string) =>
    setDraft((d) => ({
      ...d,
      stepsFollowed: d.stepsFollowed.includes(id)
        ? d.stepsFollowed.filter((s) => s !== id)
        : [...d.stepsFollowed, id],
    }));

  const followed = draft.stepsFollowed.filter((id) => steps.some((s) => s.id === id));
  const adherence = steps.length ? (followed.length / steps.length) * 100 : null;
  const missedCritical = steps.some((s) => s.critical && !draft.stepsFollowed.includes(s.id));

  const set = <K extends keyof TradeDraft>(key: K, value: TradeDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  usePasteImages((urls) => setDraft((d) => ({ ...d, images: [...d.images, ...urls] })));

  const canCompute =
    draft.entryPrice !== null &&
    draft.exitPrice !== null &&
    Number.isFinite(draft.entryPrice) &&
    Number.isFinite(draft.exitPrice as number) &&
    draft.quantity > 0;

  const computed = useMemo(
    () =>
      canCompute
        ? Number(computePnl(draft.direction, draft.entryPrice, draft.exitPrice as number, draft.quantity, draft.fees).toFixed(2))
        : null,
    [canCompute, draft.direction, draft.entryPrice, draft.exitPrice, draft.quantity, draft.fees]
  );

  useEffect(() => {
    if (!pnlManual && !stillOpen && computed !== null) {
      setDraft((d) => (d.pnl === computed ? d : { ...d, pnl: computed }));
    }
  }, [computed, pnlManual, stillOpen]);

  // Riesgo sugerido a partir del stop, si el usuario aun no lo ha puesto.
  const riskFromStop =
    draft.stopLoss !== null && draft.entryPrice
      ? Math.abs(draft.entryPrice - draft.stopLoss) * draft.quantity
      : null;

  const r = draft.riskAmount && draft.riskAmount > 0 ? draft.pnl / draft.riskAmount : null;

  /* Avisos en vivo: se comparan los números de la operación con los
     límites de la estrategia mientras se rellena el formulario, para
     que se vea antes de guardar y no una semana después. */
  const allTrades = useStore((s) => s.db.trades);
  const accountBalance = useMemo(() => {
    if (!account) return 0;
    const realized = allTrades
      .filter((t) => t.accountId === account.id && t.closedAt && t.id !== trade?.id)
      .reduce((sum, t) => sum + t.pnl, 0);
    return account.initialBalance + realized;
  }, [account, allTrades, trade?.id]);

  const { hasInvalid, Provider } = useNumberValidity();
  // Al pulsar una calculadora se remonta su campo: rehace el texto aunque el valor no cambie.
  const [pnlKey, setPnlKey] = useState(0);
  const [riskKey, setRiskKey] = useState(0);
  const warnings: string[] = tradeWarnings({ ...draft, stillOpen });
  if (strategy) {
    const { risk } = strategy;
    if (risk.maxRiskPerTradePct !== null && draft.riskAmount !== null && accountBalance > 0) {
      const allowed = (accountBalance * risk.maxRiskPerTradePct) / 100;
      if (draft.riskAmount > allowed + 0.01) {
        warnings.push(
          `El riesgo supera el ${risk.maxRiskPerTradePct} % de tu balance (máximo ${money(allowed, currency)}).`
        );
      }
    }
    if (risk.maxRiskPerTradeAmount !== null && draft.riskAmount !== null && draft.riskAmount > risk.maxRiskPerTradeAmount + 0.01) {
      warnings.push(`El riesgo supera el máximo de ${money(risk.maxRiskPerTradeAmount, currency)} por operación.`);
    }
    if (risk.minRiskReward !== null) {
      const rr = plannedRiskReward({ ...draft, id: '', createdAt: '', updatedAt: '' } as Trade);
      if (rr !== null && rr < risk.minRiskReward - 0.01) {
        warnings.push(
          `El objetivo está a ${fmtNumber(rr, 2)}R y tu plan pide al menos ${risk.minRiskReward}R.`
        );
      }
    }
  }

  const valid =
    draft.symbol.trim().length > 0 &&
    Boolean(draft.openedAt) &&
    !hasInvalid &&
    !closesBeforeOpening({ ...draft, stillOpen });

  const submit = () => {
    if (!valid) return;
    onSave({
      ...draft,
      symbol: draft.symbol.trim().toUpperCase(),
      // Con estrategia asignada manda ella; si no, el texto libre.
      strategy: strategy ? strategy.name : draft.strategy.trim(),
      strategyId: strategy?.id ?? null,
      stepsFollowed: strategy ? followed : [],
      stepsTotal: strategy ? steps.length : 0,
      closedAt: stillOpen ? null : draft.closedAt || draft.openedAt,
      pnl: stillOpen ? 0 : draft.pnl,
      exitPrice: stillOpen ? null : draft.exitPrice,
    });
  };

  return (
    <Provider>
      <Modal
        wide
        title={trade ? 'Editar operación' : 'Nueva operación'}
        onClose={onClose}
        footer={
          <>
            {onDelete && (
              <button
                className="btn btn-danger"
                style={{ marginRight: 'auto' }}
                onClick={async () => {
                  const ok = await storage.confirm({
                    message: '¿Eliminar esta operación?',
                    detail: 'No se puede deshacer.',
                  });
                  if (ok) onDelete();
                }}
              >
                <Trash2 size={14} /> Eliminar
              </button>
            )}
            <button className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn btn-primary" onClick={submit} disabled={!valid}>
              {trade ? 'Guardar cambios' : 'Añadir operación'}
            </button>
          </>
        }
      >
        <div className="form-section">
          <div className="form-grid">
            <Field label="Símbolo">
              <input
                className="input"
                list="symbol-list"
                autoFocus
                placeholder="EURUSD, NQ, AAPL…"
                value={draft.symbol}
                onChange={(e) => set('symbol', e.target.value.toUpperCase())}
              />
              <datalist id="symbol-list">
                {knownSymbols.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>

            <Field label="Dirección">
              <Segmented<Direction>
                value={draft.direction}
                onChange={(value) => set('direction', value)}
                options={[
                  { value: 'long', label: 'Largo', className: 'long' },
                  { value: 'short', label: 'Corto', className: 'short' },
                ]}
              />
            </Field>

            {!backtestId && accounts.length > 1 && (
              <Field label="Cuenta">
                <select
                  className="select"
                  value={draft.accountId ?? ''}
                  onChange={(e) => set('accountId', e.target.value || null)}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="Sesión">
              <select
                className="select"
                value={draft.session}
                onChange={(e) => set('session', e.target.value as MarketSession)}
              >
                {SESSIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        <div className="form-section">
          <span className="form-section-title">Ejecución</span>
          <div className="form-grid">
            <Field label="Apertura">
              <input
                className="input"
                type="datetime-local"
                value={draft.openedAt}
                onChange={(e) => set('openedAt', e.target.value)}
              />
            </Field>
            <Field label="Cierre">
              <input
                className="input"
                type="datetime-local"
                disabled={stillOpen}
                value={draft.closedAt ?? ''}
                onChange={(e) => set('closedAt', e.target.value)}
              />
            </Field>
            <Field label="Tamaño / contratos">
              <NumberInput kind="amount" value={draft.quantity} onChange={(v) => set('quantity', v ?? 0)} placeholder="1" />
            </Field>
            <Field label="Comisiones">
              <NumberInput kind="amount" value={draft.fees} onChange={(v) => set('fees', v ?? 0)} placeholder="0" />
            </Field>
          </div>

          <label className="checkbox">
            <input type="checkbox" checked={stillOpen} onChange={(e) => setStillOpen(e.target.checked)} />
            <span>La posición sigue abierta (no cuenta para el resultado)</span>
          </label>

          <div className="form-grid">
            <Field label="Precio de entrada">
              <NumberInput kind="price" value={draft.entryPrice} onChange={(v) => set('entryPrice', v ?? 0)} />
            </Field>
            <Field label="Precio de salida">
              <NumberInput kind="price" value={draft.exitPrice} onChange={(v) => set('exitPrice', v)} />
            </Field>
            <Field label="Stop loss">
              <NumberInput kind="price" value={draft.stopLoss} onChange={(v) => set('stopLoss', v)} />
            </Field>
            <Field label="Take profit">
              <NumberInput kind="price" value={draft.takeProfit} onChange={(v) => set('takeProfit', v)} />
            </Field>
          </div>
        </div>

        <div className="form-section">
          <span className="form-section-title">Resultado</span>
          <div className="form-grid">
            <Field
              label="Resultado neto"
              hint={
                computed !== null && !stillOpen
                  ? `Calculado desde precios: ${money(computed, currency)}`
                  : 'Comisiones ya descontadas'
              }
            >
              <div className="row" style={{ gap: 6 }}>
                <NumberInput
                  key={pnlKey}
                  kind="amount"
                  value={stillOpen ? 0 : draft.pnl}
                  onChange={(v) => {
                    setPnlManual(true);
                    set('pnl', v ?? 0);
                  }}
                />
                {computed !== null && (
                  <button
                    className="btn btn-icon"
                    title="Recalcular desde los precios"
                    onClick={() => {
                      setPnlManual(false);
                      setPnlKey((k) => k + 1);
                      set('pnl', computed);
                    }}
                  >
                    <Calculator size={15} />
                  </button>
                )}
              </div>
            </Field>

            <Field
              label="Riesgo asumido"
              hint={
                riskFromStop
                  ? `Según el stop: ${money(riskFromStop, currency)}`
                  : 'En dinero, para calcular las R'
              }
            >
              <div className="row" style={{ gap: 6 }}>
                <NumberInput key={riskKey} kind="amount" value={draft.riskAmount} onChange={(v) => set('riskAmount', v)} />
                {riskFromStop !== null && (
                  <button
                    className="btn btn-icon"
                    title="Usar el riesgo del stop"
                    onClick={() => {
                      setRiskKey((k) => k + 1);
                      set('riskAmount', Number(riskFromStop.toFixed(2)));
                    }}
                  >
                    <Calculator size={15} />
                  </button>
                )}
              </div>
            </Field>

            <Field label="Múltiplo R">
              <div
                className="input num"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'var(--surface-3)',
                  fontWeight: 650,
                }}
              >
                <span className={r === null ? 'faint' : r >= 0 ? 'pos' : 'neg'}>
                  {r === null ? '—' : `${r > 0 ? '+' : ''}${fmtNumber(r, 2)} R`}
                </span>
              </div>
            </Field>

            <Field label="Calidad de ejecución" hint="¿Seguiste tu plan?">
              <Rating value={draft.execution} onChange={(v) => set('execution', v)} />
            </Field>
          </div>
        </div>

        {warnings.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'color-mix(in srgb, var(--amber) 12%, transparent)',
              border: '1px solid color-mix(in srgb, var(--amber) 35%, transparent)',
            }}
          >
            {warnings.map((warning) => (
              <div key={warning} className="row" style={{ gap: 8, fontSize: 12.5, alignItems: 'flex-start' }}>
                <CircleAlert size={14} className="warn" style={{ flexShrink: 0, marginTop: 2 }} />
                <span className="warn" style={{ flex: 1, minWidth: 0 }}>{warning}</span>
              </div>
            ))}
          </div>
        )}

        {/* --------------------- Plan de la estrategia --------------------- */}
        {strategy && steps.length > 0 && (
          <div className="form-section">
            <div className="row">
              <span className="form-section-title">
                <Target size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                Plan de {strategy.name}
              </span>
              <span className="spacer row" style={{ gap: 8 }}>
                <span className={`num ${gradeClass(adherence)}`} style={{ fontSize: 15, fontWeight: 700 }}>
                  {adherence === null ? '—' : `${Math.round(adherence)} %`}
                </span>
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      stepsFollowed: followed.length === steps.length ? [] : steps.map((s) => s.id),
                    }))
                  }
                >
                  {followed.length === steps.length ? 'Desmarcar todo' : 'Marcar todo'}
                </button>
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {steps.map((step) => {
                const done = draft.stepsFollowed.includes(step.id);
                return (
                  <label
                    key={step.id}
                    className="checkbox"
                    style={{
                      padding: '7px 10px',
                      borderRadius: 'var(--radius-sm)',
                      background: done ? 'var(--green-soft)' : 'var(--surface-2)',
                      border: '1px solid',
                      borderColor: done ? 'color-mix(in srgb, var(--green) 35%, transparent)' : 'var(--border-soft)',
                      alignItems: 'flex-start',
                      gap: 10,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() => toggleStep(step.id)}
                      style={{ marginTop: 1, accentColor: done ? 'var(--green)' : undefined }}
                    />
                    <span style={{ fontSize: 13, lineHeight: 1.45 }}>
                      {step.text}
                      {step.critical && (
                        <Zap
                          size={11}
                          className="warn"
                          style={{ verticalAlign: -1, marginLeft: 6 }}
                          aria-label="Paso crítico"
                        />
                      )}
                    </span>
                  </label>
                );
              })}
            </div>

            {missedCritical && (
              <span className="warn" style={{ fontSize: 11.5 }}>
                Falta algún paso crítico: esta operación contará como fuera de plan.
              </span>
            )}
          </div>
        )}

        <div className="form-section">
          <span className="form-section-title">Contexto</span>
          <div className="form-grid">
            {strategy ? (
              <Field label="Estrategia" hint="Viene de la cuenta seleccionada">
                <div
                  className="input row"
                  style={{ background: 'var(--surface-3)', gap: 8, fontWeight: 600 }}
                >
                  <span className="dot" style={{ background: strategy.color }} />
                  {strategy.name}
                </div>
              </Field>
            ) : (
              <Field label="Estrategia / setup">
                <input
                  className="input"
                  list="strategy-list"
                  placeholder="Breakout, FVG, reversión…"
                  value={draft.strategy}
                  onChange={(e) => set('strategy', e.target.value)}
                />
                <datalist id="strategy-list">
                  {knownStrategies.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </Field>
            )}
            <Field label="Etiquetas">
              <TagInput tags={draft.tags} onChange={(tags) => set('tags', tags)} suggestions={knownTags} />
            </Field>
          </div>

          <Field label="Notas">
            <textarea
              className="textarea"
              placeholder="Por qué entraste, cómo gestionaste, qué harías distinto…"
              value={draft.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </Field>

          <Field label="Capturas">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Thumbs
                images={draft.images}
                onOpen={setZoom}
                onRemove={(url) => set('images', draft.images.filter((i) => i !== url))}
              />
              <ImageDrop onAdd={(urls) => set('images', [...draft.images, ...urls])} />
            </div>
          </Field>
        </div>
      </Modal>
      {zoom && <Lightbox src={zoom} onClose={() => setZoom(null)} />}
    </Provider>
  );
}
