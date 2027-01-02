import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateDb } from '../src/lib/migrate.ts';
import { normalizeA11ySettings, normalizeFontScale } from '../src/lib/a11ySettings.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

test('las copias antiguas reciben los ajustes de accesibilidad por defecto', () => {
  const migrated = migrateDb({ version: 3, accounts: [], trades: [], settings: { locale: 'es-ES' } });
  assert.deepEqual(normalizeA11ySettings(migrated.settings), {
    fontScale: 100,
    reduceMotion: false,
    highContrast: false,
    colorBlind: false,
  });
  assert.equal(normalizeFontScale(180), 150);
  assert.equal(normalizeFontScale(40), 100);
  assert.equal(normalizeFontScale('130'), 130);
  assert.equal(normalizeFontScale({ toString: null }), 100);
  assert.equal(normalizeFontScale(null), 100);
  assert.equal(normalizeFontScale(undefined), 100);
});

test('los avisos, atajos y ajustes de la fase 4 estan en el codigo', () => {
  const app = read('src/App.tsx');
  const ui = read('src/components/ui.tsx');
  const day = read('src/components/DayPanel.tsx');
  const form = read('src/components/TradeForm.tsx');
  const settings = read('src/views/Settings.tsx');
  const css = read('src/styles.css');
  assert.match(app, /role="status"/);
  assert.match(app, /if \(dialogOpen\(\)\) return;/);
  assert.match(app, /dialogOpen\(\)/);
  assert.match(app, /F1/);
  assert.match(ui, /8000/);
  assert.match(ui, /Cerrar/);
  assert.match(day, /role="alert"/);
  assert.match(form, /trade-wizard-warnings" role="alert"/);
  assert.match(form, /role="status"/);
  assert.match(settings, /Reducir animaciones/);
  assert.match(settings, /Alto contraste/);
  assert.match(settings, /daltonismo/);
  assert.match(css, /data-color-blind='true'/);
  assert.match(css, /data-contrast='high'/);
  assert.match(css, /data-reduce-motion='true'/);
  assert.match(css, /zoom: var\(--ui-zoom/);
  assert.match(css, /--app-h: calc\(100vh \/ var\(--ui-zoom, 1\)\)/);
  assert.match(css, /height: var\(--app-h\)/);
  assert.match(css, /@container main \(max-width: 980px\)/);
  assert.match(css, /overflow-x: hidden/);
});
