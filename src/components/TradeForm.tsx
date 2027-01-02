import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Calculator, CircleAlert, Target, Trash2, Zap } from 'lucide-react';
import { DEFAULT_EMOTIONS, DEFAULT_MISTAKE_TAGS, type Account, type Currency, type Direction, type MarketSession, type Trade } from '../types';
import { computePnl, computeRisk } from '../lib/calc';
import { gradeClass, plannedRiskReward, warningsForSave } from '../lib/discipline';
import { money, number as fmtNumber } from '../lib/format';
import { nowLocalInput } from '../lib/id';
import { findInstrument, multiplierForTrade } from '../lib/instruments';
import { storage } from '../lib/storage';
import { useStore } from '../store';
import {
  TRADE_WIZARD_STEPS,
  advanceWizard,
  canOpenStep,
  canSaveTrade,
  draftsEqual,
  initialNav,
  jumpWizard,
  requiredFieldsReady,
  resultOriginLabel,
  retreatWizard,
  stepAnnouncement,
  stepName,
  type StepValidationInput,
  type TradeWizardStep,
  type WizardNavState,
} from '../lib/tradeWizard';
import { tradeWarnings } from '../lib/validate';
import { Field, ImageDrop, Lightbox, Modal, NumberInput, Rating, Segmented, TagInput, Thumbs, useNumberValidity, usePasteImages } from './ui';

export type TradeDraft = Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>;

const SESSIONS: { value: MarketSession; label: string }[] = [
  { value: 'asia', label: 'Asia' },
  { value: 'londres', label: 'Londres' },
  { value: 'ny', label: 'Nueva York' },
  { value: 'otra', label: 'Otra' },
];

function emptyDraft(accountId: string | null, backtestId: string | null, strategyId: string | null): TradeDraft {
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
    pnlManual: false,
    riskManual: false,
    importKey: null,
    strategy: '',
    strategyId,
    stepsFollowed: [],
    stepsTotal: 0,
    session: 'londres',
    tags: [],
    mistakeTags: [],
    emotionBefore: null,
    emotionAfter: null,
    maePrice: null,
    mfePrice: null,
    execution: null,
    notes: '',
    images: [],
  };
}

function focusWizardField(field: string) {
  const root = document.querySelector('.modal.trade-wizard');
  if (!root) return;
  if (field === 'invalid-number') {
    root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  const host = root.querySelector(`[data-wizard-field="${field}"]`);
  host?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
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
  knownMistakes,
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
  knownMistakes?: string[];
  onSave: (draft: TradeDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const strategies = useStore((s) => s.db.strategies);
  const instruments = useStore((s) => s.db.instruments);
  const allTrades = useStore((s) => s.db.trades);
  const initialAccount = accounts.find((a) => a.id === accountId);
  const editing = Boolean(trade);

  const [initialDraft] = useState<TradeDraft>(() =>
    trade ? { ...trade } : emptyDraft(accountId, backtestId, initialAccount?.strategyId ?? null)
  );
  const [draft, setDraft] = useState<TradeDraft>(initialDraft);
  // En una operación nueva el resultado se recalcula solo a partir de los
  // precios; al editar una ya guardada se respeta lo que hubiera, para no
  // pisar un importe que venga del broker.
  const [pnlManual, setPnlManual] = useState(() => Boolean(trade?.pnlManual ?? trade));
  const [riskManual, setRiskManual] = useState(() => Boolean(trade?.riskManual ?? (trade && trade.riskAmount !== null)));
  const [stillOpen, setStillOpen] = useState(() => (trade ? !trade.closedAt : false));
  const [zoom, setZoom] = useState<string | null>(null);
  const [nav, setNav] = useState<WizardNavState>(initialNav);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [announcement, setAnnouncement] = useState(() => stepAnnouncement(1));
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const skipTitleFocus = useRef(true);
  const liveState = useRef({ draft, stillOpen, pnlManual, riskManual });
  liveState.current = { draft, stillOpen, pnlManual, riskManual };
  const snapshot = useRef(liveState.current);
  const snapshotReady = useRef(false);

  const account = accounts.find((a) => a.id === draft.accountId);
  const strategy = strategies.find((s) => s.id === draft.strategyId) ?? null;
  const steps = strategy?.steps ?? [];
  const instrument = findInstrument(instruments, draft.symbol);
  const pnlMultiplier = multiplierForTrade(instruments, draft, draft.exitPrice ?? draft.entryPrice);
  const riskMultiplier = multiplierForTrade(instruments, draft, draft.entryPrice);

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

  const set = <K extends keyof TradeDraft>(key: K, value: TradeDraft[K]) => {
    setFieldError(null);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const addImages = useCallback((urls: string[]) => {
    setDraft((d) => ({ ...d, images: [...d.images, ...urls] }));
  }, []);
  usePasteImages(addImages);

  const canCompute =
    draft.entryPrice !== null &&
    draft.exitPrice !== null &&
    Number.isFinite(draft.entryPrice) &&
    Number.isFinite(draft.exitPrice as number) &&
    draft.quantity > 0;

  const computed = useMemo(
    () =>
      canCompute
        ? Number(
            computePnl(
              draft.direction,
              draft.entryPrice,
              draft.exitPrice as number,
              draft.quantity,
              draft.fees,
              pnlMultiplier
            ).toFixed(2)
          )
        : null,
    [canCompute, draft.direction, draft.entryPrice, draft.exitPrice, draft.quantity, draft.fees, pnlMultiplier]
  );

  useEffect(() => {
    if (!pnlManual && !stillOpen && computed !== null) {
      setDraft((d) => (d.pnl === computed ? d : { ...d, pnl: computed, pnlManual: false }));
    }
  }, [computed, pnlManual, stillOpen]);

  const riskFromStop =
    draft.stopLoss !== null && draft.entryPrice
      ? Number(computeRisk(draft.entryPrice, draft.stopLoss, draft.quantity, riskMultiplier).toFixed(2))
      : null;

  useEffect(() => {
    if (!riskManual && riskFromStop !== null) {
      setDraft((d) => (d.riskAmount === riskFromStop ? d : { ...d, riskAmount: riskFromStop, riskManual: false }));
    }
  }, [riskFromStop, riskManual]);

  const r = draft.riskAmount && draft.riskAmount > 0 ? draft.pnl / draft.riskAmount : null;
  const plannedRr = plannedRiskReward({ ...draft, id: '', createdAt: '', updatedAt: '' } as Trade);
  const imported = Boolean(draft.importKey);
  const pnlOrigin = resultOriginLabel({ manual: pnlManual, imported });
  const riskOrigin = resultOriginLabel({ manual: riskManual, imported });

  const accountBalance = useMemo(() => {
    if (!account) return 0;
    const realized = allTrades
      .filter((t) => t.accountId === account.id && t.closedAt && t.id !== trade?.id)
      .reduce((sum, t) => sum + t.pnl, 0);
    return account.initialBalance + realized;
  }, [account, allTrades, trade?.id]);

  const { hasInvalid, Provider } = useNumberValidity();
  const [pnlKey, setPnlKey] = useState(0);
  const [riskKey, setRiskKey] = useState(0);

  const validationInput: StepValidationInput = {
    symbol: draft.symbol,
    openedAt: draft.openedAt,
    closedAt: draft.closedAt,
    stillOpen,
    hasInvalidNumbers: hasInvalid,
  };

  const warnings: string[] = tradeWarnings({ ...draft, stillOpen });
  if (!instrument && draft.symbol.trim()) {
    warnings.push(
      `No hay ficha de ${draft.symbol.trim()} en el catálogo: el resultado se calcula sin multiplicador. Añádelo en Instrumentos.`
    );
  }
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
      if (plannedRr !== null && plannedRr < risk.minRiskReward - 0.01) {
        warnings.push(
          `El objetivo está a ${fmtNumber(plannedRr, 2)}R y tu plan pide al menos ${risk.minRiskReward}R.`
        );
      }
    }
  }
  if (!backtestId) {
    const limitWarnings = warningsForSave(
      {
        ...draft,
        id: trade?.id ?? '',
        closedAt: stillOpen ? null : draft.closedAt || draft.openedAt,
        pnl: stillOpen ? 0 : draft.pnl,
      },
      allTrades,
      strategies,
      account ?? null
    );
    for (const warning of limitWarnings) {
      if (!warnings.includes(warning.message)) warnings.push(warning.message);
    }
  }

  const valid = canSaveTrade(validationInput);
  const canQuickSave = nav.step >= 2 && nav.step < 5 && requiredFieldsReady(validationInput) && valid;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      snapshot.current = liveState.current;
      snapshotReady.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const dirty = snapshotReady.current && !draftsEqual(snapshot.current, { draft, stillOpen, pnlManual, riskManual });

  const requestClose = useCallback(async () => {
    if (dirty) {
      const ok = await storage.confirm({
        title: 'Cambios sin guardar',
        message: 'Hay cambios sin guardar. ¿Cerrar de todos modos?',
        detail: 'Si cierras ahora, se perderá lo que hayas escrito en esta operación.',
        confirmLabel: 'Descartar cambios',
      });
      if (!ok) return;
    }
    onClose();
  }, [dirty, onClose]);

  const applyNav = (next: WizardNavState) => {
    setNav(next);
    setFieldError(null);
    setAnnouncement(stepAnnouncement(next.step));
  };

  const failValidation = (field: string, message: string, step?: TradeWizardStep) => {
    if (step && step !== nav.step) applyNav({ ...nav, step });
    setFieldError({ field, message });
    requestAnimationFrame(() => focusWizardField(field));
  };

  const goNext = () => {
    const result = advanceWizard(nav, validationInput);
    if (!result.ok) {
      failValidation(result.error.field, result.error.message);
      return;
    }
    applyNav(result.nav);
  };

  const goPrev = () => {
    applyNav(retreatWizard(nav));
  };

  const goTo = (target: TradeWizardStep) => {
    const result = jumpWizard(nav, target, editing, validationInput);
    if (!result.ok) {
      failValidation(result.error.field, result.error.message, result.step);
      return;
    }
    applyNav(result.nav);
  };

  useEffect(() => {
    if (skipTitleFocus.current) {
      skipTitleFocus.current = false;
      return;
    }
    titleRef.current?.focus();
  }, [nav.step]);

  const submit = async () => {
    if (!canSaveTrade(validationInput)) {
      const step: TradeWizardStep = !draft.symbol.trim() ? 1 : 2;
      const result = jumpWizard(nav, step, true, validationInput);
      if (!result.ok) failValidation(result.error.field, result.error.message, result.step);
      else {
        const check = step === 1
          ? { field: 'symbol', message: 'El símbolo es obligatorio.' }
          : { field: draft.openedAt ? 'invalid-number' : 'openedAt', message: 'Revisa los campos obligatorios de la ejecución.' };
        failValidation(check.field, check.message, step);
      }
      return;
    }
    const payload: TradeDraft = {
      ...draft,
      symbol: draft.symbol.trim().toUpperCase(),
      strategy: strategy ? strategy.name : draft.strategy.trim(),
      strategyId: strategy?.id ?? null,
      stepsFollowed: strategy ? followed : [],
      stepsTotal: strategy ? steps.length : 0,
      closedAt: stillOpen ? null : draft.closedAt || draft.openedAt,
      pnl: stillOpen ? 0 : draft.pnl,
      exitPrice: stillOpen ? null : draft.exitPrice,
      pnlManual,
      riskManual,
      riskAmount:
        draft.riskAmount ??
        (draft.stopLoss !== null && draft.entryPrice
          ? Number(computeRisk(draft.entryPrice, draft.stopLoss, draft.quantity, riskMultiplier).toFixed(2))
          : null),
    };

    if (!backtestId) {
      const limitWarnings = warningsForSave(
        { ...payload, id: trade?.id ?? '' },
        allTrades,
        strategies,
        account ?? null
      );
      if (limitWarnings.length) {
        const ok = await storage.confirm({
          title: 'Límites de la jornada',
          message: 'Esta operación incumple algún límite de tu plan.',
          detail: limitWarnings.map((w) => w.message).join('\n'),
          confirmLabel: 'Guardar igualmente',
        });
        if (!ok) return;
      }
    }

    onSave(payload);
  };

  const onWizardKeyDown = (event: globalThis.KeyboardEvent) => {
    if (event.key !== 'Enter' || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (!shellRef.current?.contains(target)) return;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
    if (target.closest('.tag-input-wrap')) return;
    event.preventDefault();
    if (nav.step === 5) void submit();
    else goNext();
  };

  useEffect(() => {
    const node = shellRef.current;
    if (!node) return;
    node.addEventListener('keydown', onWizardKeyDown);
    return () => node.removeEventListener('keydown', onWizardKeyDown);
  });

  const catalogSymbols = [...new Set([...instruments.map((i) => i.symbol), ...knownSymbols])].sort();
  const activeStrategies = strategies.filter((s) => !s.archived || s.id === draft.strategyId);
  const instrumentHint = instrument
    ? `${instrument.name} · ${fmtNumber(instrument.pointValue, instrument.pointValue >= 1 ? 2 : 5)} por punto · tick ${fmtNumber(instrument.tickSize, instrument.tickSize < 0.01 ? 5 : 2)}`
    : draft.symbol.trim()
      ? 'Sin ficha en el catálogo: el resultado se calcula sin multiplicador'
      : null;

  const errorFor = (field: string) => (fieldError?.field === field ? fieldError.message : undefined);

  return (
    <Provider>
      <Modal
        wide
        className="trade-wizard"
        title={trade ? 'Editar operación' : 'Nueva operación'}
        subtitle={instrumentHint}
        headerExtra={<span className="trade-wizard-required">* Obligatorio</span>}
        onClose={() => void requestClose()}
        footer={
          <>
            {onDelete && (
              <button
                type="button"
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
            <button type="button" className="btn" onClick={() => void requestClose()}>
              Cancelar
            </button>
            {nav.step > 1 && (
              <button type="button" className="btn" onClick={goPrev}>
                Anterior
              </button>
            )}
            {canQuickSave && (
              <button type="button" className="btn" onClick={() => void submit()}>
                Guardar
              </button>
            )}
            {nav.step < 5 ? (
              <button type="button" className="btn btn-primary" onClick={goNext}>
                Siguiente
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={!valid}>
                Guardar
              </button>
            )}
          </>
        }
      >
        <div className="trade-wizard-shell" ref={shellRef}>
          <div className="trade-wizard-progress">
            <p className="trade-wizard-count">Paso {nav.step} de 5</p>
            <ol className="trade-wizard-steps">
              {TRADE_WIZARD_STEPS.map((item) => {
                const reachable = canOpenStep(item.id, nav, editing);
                return (
                  <li key={item.id} aria-current={nav.step === item.id ? 'step' : undefined}>
                    <button
                      type="button"
                      className={nav.step === item.id ? 'on' : undefined}
                      disabled={!reachable}
                      onClick={() => goTo(item.id)}
                    >
                      <span className="trade-wizard-index">{item.id}</span>
                      {item.name}
                    </button>
                  </li>
                );
              })}
            </ol>
            {draft.images.length > 0 && (
              <span className="trade-wizard-shots">
                {draft.images.length} {draft.images.length === 1 ? 'captura' : 'capturas'}
              </span>
            )}
          </div>

          <div className="sr-only" role="status">
            {announcement}
          </div>

          <h3 ref={titleRef} className="trade-wizard-step-title" tabIndex={-1}>
            {stepName(nav.step)}
          </h3>

          <div className="trade-wizard-step" hidden={nav.step !== 1}>
            <div className="form-grid trade-wizard-grid-3">
              <div data-wizard-field="symbol">
                <Field
                  label="Símbolo *"
                  error={errorFor('symbol')}
                  hint={instrument ? undefined : 'Elige un instrumento del catálogo para aplicar el multiplicador'}
                >
                  <input
                    className="input"
                    list="symbol-list"
                    data-autofocus
                    placeholder="NQ, MNQ, EURUSD…"
                    value={draft.symbol}
                    aria-required="true"
                    onChange={(e) => set('symbol', e.target.value.toUpperCase())}
                  />
                  <datalist id="symbol-list">
                    {catalogSymbols.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </Field>
              </div>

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
                    onChange={(e) => {
                      const nextId = e.target.value || null;
                      const nextAccount = accounts.find((a) => a.id === nextId);
                      setDraft((d) => ({
                        ...d,
                        accountId: nextId,
                        strategyId: d.strategyId ?? nextAccount?.strategyId ?? null,
                      }));
                    }}
                  >
                    {accounts.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              <Field
                label="Estrategia"
                hint={
                  account?.strategyId
                    ? 'Por defecto, la de la cuenta. Puedes elegir otra en esta operación.'
                    : 'Opcional: así se comprueban los pasos y los límites del plan'
                }
              >
                {activeStrategies.length > 0 ? (
                  <select
                    className="select"
                    value={draft.strategyId ?? ''}
                    onChange={(e) => {
                      const id = e.target.value || null;
                      const chosen = strategies.find((s) => s.id === id);
                      setDraft((d) => ({
                        ...d,
                        strategyId: id,
                        strategy: chosen?.name ?? '',
                        stepsFollowed: [],
                        stepsTotal: chosen?.steps.length ?? 0,
                      }));
                    }}
                  >
                    <option value="">Sin estrategia definida</option>
                    {activeStrategies.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="input"
                    list="strategy-list"
                    placeholder="Breakout, FVG, reversión…"
                    value={draft.strategy}
                    onChange={(e) => set('strategy', e.target.value)}
                  />
                )}
                <datalist id="strategy-list">
                  {knownStrategies.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </Field>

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

          <div className="trade-wizard-step" hidden={nav.step !== 2}>
            <div className="form-grid trade-wizard-grid-4">
              <Field label="Precio de entrada">
                <NumberInput kind="price" value={draft.entryPrice} onChange={(v) => set('entryPrice', v ?? 0)} />
              </Field>
              <Field label="Stop loss">
                <NumberInput kind="price" value={draft.stopLoss} onChange={(v) => set('stopLoss', v)} />
              </Field>
              <Field label="Take profit">
                <NumberInput kind="price" value={draft.takeProfit} onChange={(v) => set('takeProfit', v)} />
              </Field>
              <Field label="Precio de salida">
                <NumberInput kind="price" value={draft.exitPrice} onChange={(v) => set('exitPrice', v)} />
              </Field>
              <Field label={instrument ? `Tamaño / ${instrument.quantityUnit}` : 'Tamaño / contratos'}>
                <NumberInput kind="amount" value={draft.quantity} onChange={(v) => set('quantity', v ?? 0)} placeholder="1" />
              </Field>
              <Field label="Comisiones">
                <NumberInput kind="amount" value={draft.fees} onChange={(v) => set('fees', v ?? 0)} placeholder="0" />
              </Field>
              <div data-wizard-field="openedAt">
                <Field label="Apertura *" error={errorFor('openedAt')}>
                  <input
                    className="input"
                    type="datetime-local"
                    value={draft.openedAt}
                    aria-required="true"
                    onChange={(e) => set('openedAt', e.target.value)}
                  />
                </Field>
              </div>
              <div data-wizard-field="closedAt">
                <Field label="Cierre" error={errorFor('closedAt')}>
                  <input
                    className="input"
                    type="datetime-local"
                    disabled={stillOpen}
                    value={draft.closedAt ?? ''}
                    onChange={(e) => set('closedAt', e.target.value)}
                  />
                </Field>
              </div>
            </div>

            <label className="checkbox">
              <input type="checkbox" checked={stillOpen} onChange={(e) => setStillOpen(e.target.checked)} />
              <span>La posición sigue abierta</span>
            </label>

            <div className="trade-summary" aria-live="polite">
              <div>
                <span className="trade-summary-label">Resultado neto</span>
                <strong className={stillOpen ? 'faint' : draft.pnl >= 0 ? 'pos' : 'neg'}>
                  {stillOpen ? '—' : money(draft.pnl, currency)}
                </strong>
                {pnlOrigin && <span className="trade-summary-origin">{pnlOrigin}</span>}
              </div>
              <div>
                <span className="trade-summary-label">Riesgo</span>
                <strong>{draft.riskAmount === null ? '—' : money(draft.riskAmount, currency)}</strong>
                {riskOrigin && <span className="trade-summary-origin">{riskOrigin}</span>}
              </div>
              <div>
                <span className="trade-summary-label">R obtenida</span>
                <strong className={r === null ? 'faint' : r >= 0 ? 'pos' : 'neg'}>
                  {r === null ? '—' : `${r > 0 ? '+' : ''}${fmtNumber(r, 2)} R`}
                </strong>
              </div>
              <div>
                <span className="trade-summary-label">RR planificado</span>
                <strong>{plannedRr === null ? '—' : `${fmtNumber(plannedRr, 2)} R`}</strong>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-ghost trade-summary-adjust"
                aria-expanded={adjustOpen}
                onClick={() => setAdjustOpen((open) => !open)}
              >
                Ajustar manualmente
              </button>
            </div>

            {adjustOpen && (
              <div className="form-grid trade-wizard-grid-2">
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
                        setDraft((d) => ({ ...d, pnl: v ?? 0, pnlManual: true }));
                      }}
                    />
                    {computed !== null && (
                      <button
                        type="button"
                        className="btn btn-icon"
                        aria-label="Recalcular desde los precios"
                        title="Recalcular desde los precios"
                        onClick={() => {
                          setPnlManual(false);
                          setPnlKey((k) => k + 1);
                          setDraft((d) => ({ ...d, pnl: computed, pnlManual: false }));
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
                    <NumberInput
                      key={riskKey}
                      kind="amount"
                      value={draft.riskAmount}
                      onChange={(v) => {
                        setRiskManual(true);
                        setDraft((d) => ({ ...d, riskAmount: v, riskManual: true }));
                      }}
                    />
                    {riskFromStop !== null && (
                      <button
                        type="button"
                        className="btn btn-icon"
                        aria-label="Usar el riesgo del stop"
                        title="Usar el riesgo del stop"
                        onClick={() => {
                          setRiskManual(false);
                          setRiskKey((k) => k + 1);
                          setDraft((d) => ({ ...d, riskAmount: riskFromStop, riskManual: false }));
                        }}
                      >
                        <Calculator size={15} />
                      </button>
                    )}
                  </div>
                </Field>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="trade-wizard-warnings" role="alert">
                {warnings.map((warning) => (
                  <div key={warning} className="row" style={{ gap: 8, fontSize: 12.5, alignItems: 'flex-start' }}>
                    <CircleAlert size={14} className="warn" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span className="warn" style={{ flex: 1, minWidth: 0 }}>{warning}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="trade-wizard-step" hidden={nav.step !== 3}>
            {strategy && steps.length > 0 ? (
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
                      type="button"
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

                <div className="trade-wizard-checklist">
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
            ) : (
              <p className="dim" style={{ margin: 0, fontSize: 13 }}>
                Elige una estrategia en el paso Operación para ver la checklist del plan.
              </p>
            )}

            <Field label="Etiquetas del setup">
              <TagInput tags={draft.tags} onChange={(tags) => set('tags', tags)} suggestions={knownTags} />
            </Field>
          </div>

          <div className="trade-wizard-step" hidden={nav.step !== 4}>
            <div className="form-grid trade-wizard-grid-2">
              <Field label="Emoción antes">
                <input
                  className="input"
                  list="emotion-before-list"
                  placeholder="Calma, FOMO…"
                  value={draft.emotionBefore ?? ''}
                  onChange={(e) => set('emotionBefore', e.target.value || null)}
                />
                <datalist id="emotion-before-list">
                  {DEFAULT_EMOTIONS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </Field>
              <Field label="Emoción después">
                <input
                  className="input"
                  list="emotion-after-list"
                  placeholder="Alivio, frustración…"
                  value={draft.emotionAfter ?? ''}
                  onChange={(e) => set('emotionAfter', e.target.value || null)}
                />
                <datalist id="emotion-after-list">
                  {DEFAULT_EMOTIONS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </Field>
              <Field label="Calidad de ejecución" hint="¿Seguiste tu plan?">
                <Rating value={draft.execution} onChange={(v) => set('execution', v)} />
              </Field>
              <Field label="Errores" hint="Separados de las etiquetas del setup, para medir su coste">
                <TagInput
                  tags={draft.mistakeTags ?? []}
                  onChange={(mistakeTags) => set('mistakeTags', mistakeTags)}
                  suggestions={[...new Set([...DEFAULT_MISTAKE_TAGS, ...(knownMistakes ?? [])])]}
                />
              </Field>
            </div>
          </div>

          <div className="trade-wizard-step" hidden={nav.step !== 5}>
            <div className="form-grid trade-wizard-grid-2">
              <Field label="MAE (precio)" hint="El peor precio en contra durante la operación">
                <NumberInput kind="price" value={draft.maePrice} onChange={(v) => set('maePrice', v)} />
              </Field>
              <Field label="MFE (precio)" hint="El mejor precio a favor durante la operación">
                <NumberInput kind="price" value={draft.mfePrice} onChange={(v) => set('mfePrice', v)} />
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
                <ImageDrop onAdd={addImages} />
              </div>
            </Field>
          </div>
        </div>
      </Modal>
      {zoom && <Lightbox src={zoom} onClose={() => setZoom(null)} />}
    </Provider>
  );
}
