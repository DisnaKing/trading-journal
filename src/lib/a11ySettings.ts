import type { Settings } from '../types';

export const DEFAULT_FONT_SCALE = 100;
export const MIN_FONT_SCALE = 100;
export const MAX_FONT_SCALE = 150;

export function normalizeFontScale(value: unknown): number {
  let numeric = Number.NaN;
  if (typeof value === 'number') numeric = value;
  else if (typeof value === 'string' && value.trim() !== '') numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_FONT_SCALE;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, Math.round(numeric)));
}

export function normalizeA11ySettings(raw: Partial<Settings> | Record<string, unknown> | null | undefined) {
  const source = raw ?? {};
  return {
    fontScale: normalizeFontScale(source.fontScale),
    reduceMotion: source.reduceMotion === true,
    highContrast: source.highContrast === true,
    colorBlind: source.colorBlind === true,
  };
}

export function applyA11ySettings(settings: Pick<Settings, 'fontScale' | 'reduceMotion' | 'highContrast' | 'colorBlind'>) {
  const root = document.documentElement;
  root.style.setProperty('--ui-zoom', String(normalizeFontScale(settings.fontScale) / 100));
  root.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false';
  root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
  root.dataset.colorBlind = settings.colorBlind ? 'true' : 'false';
}
