import { closesBeforeOpening } from './validate';

export const TRADE_WIZARD_STEPS = [
  { id: 1, name: 'Operación' },
  { id: 2, name: 'Ejecución' },
  { id: 3, name: 'Plan' },
  { id: 4, name: 'Psicología' },
  { id: 5, name: 'Notas y capturas' },
] as const;

export type TradeWizardStep = (typeof TRADE_WIZARD_STEPS)[number]['id'];

export interface WizardNavState {
  step: TradeWizardStep;
  maxVisited: TradeWizardStep;
}

export interface StepValidationInput {
  symbol: string;
  openedAt: string;
  closedAt: string | null;
  stillOpen: boolean;
  hasInvalidNumbers: boolean;
}

export type StepValidation =
  | { ok: true }
  | { ok: false; field: string; message: string };

export interface WizardSession<T> {
  nav: WizardNavState;
  draft: T;
}

export function stepName(step: TradeWizardStep): string {
  return TRADE_WIZARD_STEPS[step - 1].name;
}

export function stepAnnouncement(step: TradeWizardStep): string {
  return `Paso ${step} de 5: ${stepName(step)}`;
}

export function initialNav(): WizardNavState {
  return { step: 1, maxVisited: 1 };
}

export function canOpenStep(target: TradeWizardStep, nav: WizardNavState, editing: boolean): boolean {
  if (target < 1 || target > 5) return false;
  if (editing) return true;
  return target <= nav.maxVisited;
}

export function validateTradeStep(step: TradeWizardStep, input: StepValidationInput): StepValidation {
  if (step === 1) {
    if (!input.symbol.trim()) {
      return { ok: false, field: 'symbol', message: 'El símbolo es obligatorio.' };
    }
    return { ok: true };
  }

  if (step === 2) {
    if (!input.openedAt) {
      return { ok: false, field: 'openedAt', message: 'La apertura es obligatoria.' };
    }
    if (input.hasInvalidNumbers) {
      return { ok: false, field: 'invalid-number', message: 'Hay un número que no se entiende.' };
    }
    if (closesBeforeOpening(input)) {
      return {
        ok: false,
        field: 'closedAt',
        message: 'La fecha de cierre es anterior a la de apertura: corrígela para poder guardar.',
      };
    }
    return { ok: true };
  }

  if (input.hasInvalidNumbers) {
    return { ok: false, field: 'invalid-number', message: 'Hay un número que no se entiende.' };
  }
  return { ok: true };
}

export function requiredFieldsReady(input: StepValidationInput): boolean {
  return validateTradeStep(1, input).ok && validateTradeStep(2, input).ok;
}

export function canSaveTrade(input: StepValidationInput): boolean {
  return requiredFieldsReady(input) && !input.hasInvalidNumbers;
}

export function advanceWizard(
  nav: WizardNavState,
  input: StepValidationInput
): { ok: true; nav: WizardNavState } | { ok: false; error: Extract<StepValidation, { ok: false }> } {
  const check = validateTradeStep(nav.step, input);
  if (!check.ok) return { ok: false, error: check };
  if (nav.step === 5) return { ok: true, nav };
  const step = (nav.step + 1) as TradeWizardStep;
  const maxVisited = (Math.max(nav.maxVisited, step) as TradeWizardStep);
  return { ok: true, nav: { step, maxVisited } };
}

export function retreatWizard(nav: WizardNavState): WizardNavState {
  if (nav.step === 1) return nav;
  return { ...nav, step: (nav.step - 1) as TradeWizardStep };
}

export function jumpWizard(
  nav: WizardNavState,
  target: TradeWizardStep,
  editing: boolean,
  input: StepValidationInput
):
  | { ok: true; nav: WizardNavState }
  | { ok: false; error: Extract<StepValidation, { ok: false }>; step: TradeWizardStep } {
  if (!canOpenStep(target, nav, editing)) {
    return {
      ok: false,
      error: { ok: false, field: 'step', message: 'Ese paso aún no está disponible.' },
      step: nav.step,
    };
  }

  if (target > nav.step) {
    for (let current = nav.step; current < target; current++) {
      const check = validateTradeStep(current as TradeWizardStep, input);
      if (!check.ok) return { ok: false, error: check, step: current as TradeWizardStep };
    }
  }

  const maxVisited = (Math.max(nav.maxVisited, target) as TradeWizardStep);
  return { ok: true, nav: { step: target, maxVisited } };
}

export function updateSessionDraft<T>(session: WizardSession<T>, patch: Partial<T>): WizardSession<T> {
  return { ...session, draft: { ...session.draft, ...patch } };
}

export function draftsEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function resultOriginLabel(opts: {
  manual: boolean;
  imported: boolean;
}): 'importado' | 'manual' | null {
  if (!opts.manual) return null;
  return opts.imported ? 'importado' : 'manual';
}
