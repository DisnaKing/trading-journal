import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ui = readFileSync(join(root, 'src/components/ui.tsx'), 'utf8');
const trades = readFileSync(join(root, 'src/views/Trades.tsx'), 'utf8');
const journals = readFileSync(join(root, 'src/views/Journals.tsx'), 'utf8');
const settings = readFileSync(join(root, 'src/views/Settings.tsx'), 'utf8');
const csv = readFileSync(join(root, 'src/components/CsvImport.tsx'), 'utf8');
const accounts = readFileSync(join(root, 'src/views/Accounts.tsx'), 'utf8');

test('Field y NumberInput asocian etiqueta, ayuda y error', () => {
  assert.match(ui, /htmlFor=\{id\}/);
  assert.match(ui, /aria-describedby/);
  assert.match(ui, /export function Field/);
  assert.match(ui, /error\?: string/);
  assert.match(ui, /id=\{id\}/);
  assert.match(ui, /aria-invalid=\{invalid \|\| undefined\}/);
});

test('Modal y Lightbox atrapan el foco y se anuncian como dialogo', () => {
  assert.match(ui, /aria-labelledby=\{titleId\}/);
  assert.match(ui, /createPortal/);
  assert.match(ui, /setRootInert\(true\)/);
  assert.match(ui, /data-lightbox/);
  assert.match(ui, /role="dialog"/);
  assert.match(ui, /Cerrar captura/);
  assert.match(ui, /restoreOpener\(openerRef\.current\)/);
  assert.match(ui, /claimDialogFocus\(\)/);
  assert.match(ui, /focusRestoreToken/);
});

test('las leyendas de radiogroup no activan el control y el foco vuelve del lightbox', () => {
  assert.match(ui, /className="field-caption"/);
  assert.match(ui, /containsGroupControl/);
  assert.match(ui, /grouped \? children : assignFieldControl/);
  assert.doesNotMatch(ui, /id=\{n === tabValue \? field\?\.id/);
  assert.match(ui, /rememberLightboxOpener/);
  assert.match(ui, /lastLightboxOpener/);
  assert.match(ui, /requestAnimationFrame/);
  assert.match(ui, /querySelectorAll<HTMLElement>\('\[role="radio"\]'\)\[next\]\?\.focus\(\)/);
});

test('los filtros, radios y nombres accesibles de la fase 2 estan en el codigo', () => {
  assert.match(trades, /aria-label="Buscar operaciones"/);
  assert.match(trades, /aria-label="Filtrar por resultado"/);
  assert.match(trades, /aria-label="Filtrar por estrategia"/);
  assert.match(trades, /aria-label="Desde" title="Desde"/);
  assert.match(trades, /aria-label="Hasta" title="Hasta"/);
  assert.match(journals, /aria-label="Buscar en el diario"/);
  assert.match(journals, /aria-label="Filtrar por etiqueta"/);
  assert.match(settings, /Paso \$\{index \+ 1\} de la checklist previa/);
  assert.match(ui, /role="radiogroup"/);
  assert.match(ui, /aria-checked=/);
  assert.match(ui, /Muy mal/);
  assert.match(ui, /COLOR_NAMES/);
  assert.match(accounts, /ColorPicker/);
  assert.match(csv, /className="sr-only" type="file"/);
  assert.doesNotMatch(csv, /type="file"[^>]*hidden/);
});
