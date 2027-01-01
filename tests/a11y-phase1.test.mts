import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'src/styles.css'), 'utf8');

function lin(channel: number) {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string) {
  const L1 = luminance(a);
  const L2 = luminance(b);
  const [hi, lo] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (hi + 0.05) / (lo + 0.05);
}

function tokenBlock(theme: 'dark' | 'light') {
  if (theme === 'dark') {
    const match = css.match(/:root \{([\s\S]*?)\n\}/);
    assert.ok(match, 'faltan los tokens oscuros');
    return match[1];
  }
  const match = css.match(/:root\[data-theme='light'\] \{([\s\S]*?)\n\}/);
  assert.ok(match, 'faltan los tokens claros');
  return match[1];
}

function token(block: string, name: string) {
  const match = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(match, `falta ${name}`);
  return match[1].toLowerCase();
}

function assertContrast(fg: string, bg: string, minimum: number, label: string) {
  const ratio = contrast(fg, bg);
  assert.ok(ratio + 1e-9 >= minimum, `${label}: ${ratio.toFixed(2)}:1 < ${minimum}:1`);
}

test('los tokens de texto y controles cumplen WCAG 2.2 AA', () => {
  const dark = tokenBlock('dark');
  const light = tokenBlock('light');

  assert.equal(token(dark, '--bg'), '#000000');
  assert.equal(token(dark, '--text-faint'), '#9a9a9a');
  assert.equal(token(dark, '--text-dim'), '#b3b3b3');
  assert.equal(token(dark, '--border-control'), '#6b6b6b');
  assert.equal(token(light, '--text-faint'), '#5b6472');
  assert.equal(token(light, '--text-dim'), '#3f4754');
  assert.equal(token(light, '--amber'), '#7a5400');
  assert.equal(token(light, '--green-text'), '#0b6a30');
  assert.equal(token(light, '--accent'), '#0956b8');
  assert.equal(token(light, '--border-control'), '#7f8898');

  const darkSurfaces = ['--bg', '--surface', '--surface-2', '--surface-3'].map((name) => token(dark, name));
  const lightSurfaces = ['--bg', '--surface', '--surface-2', '--surface-3'].map((name) => token(light, name));
  const darkControlSurfaces = ['--bg', '--surface', '--surface-2'].map((name) => token(dark, name));
  const lightControlSurfaces = ['--bg', '--surface', '--surface-2'].map((name) => token(light, name));

  for (const bg of darkSurfaces) {
    assertContrast(token(dark, '--text-faint'), bg, 4.5, `oscuro faint sobre ${bg}`);
    assertContrast(token(dark, '--text-dim'), bg, 4.5, `oscuro dim sobre ${bg}`);
  }
  for (const bg of darkControlSurfaces) {
    assertContrast(token(dark, '--border-control'), bg, 3, `oscuro borde de control sobre ${bg}`);
  }
  for (const bg of lightSurfaces) {
    assertContrast(token(light, '--text-faint'), bg, 4.5, `claro faint sobre ${bg}`);
    assertContrast(token(light, '--text-dim'), bg, 4.5, `claro dim sobre ${bg}`);
    assertContrast(token(light, '--amber'), bg, 4.5, `claro amber sobre ${bg}`);
    assertContrast(token(light, '--accent'), bg, 4.5, `claro accent sobre ${bg}`);
  }
  for (const bg of lightControlSurfaces) {
    assertContrast(token(light, '--border-control'), bg, 3, `claro borde de control sobre ${bg}`);
  }

  assertContrast(token(light, '--green-text'), token(light, '--green-soft'), 4.5, 'día verde sobre celda verde');
  assertContrast(token(light, '--green-text'), token(light, '--surface'), 4.5, 'texto verde claro');
  assertContrast(token(dark, '--green-text'), token(dark, '--green-soft'), 4.5, 'texto verde oscuro');
  assertContrast(token(light, '--accent'), token(light, '--accent-soft'), 4.5, 'acento claro sobre pastilla');
});

test('la hoja de estilos cubre foco, movimiento reducido y forced-colors', () => {
  assert.match(css, /\.input:focus-visible,\s*\.select:focus-visible,\s*\.textarea:focus-visible \{[^}]*outline:\s*2px solid var\(--accent\)/);
  assert.match(css, /\.editor-title:focus-visible/);
  assert.match(css, /\.block-text:focus-visible/);
  assert.match(css, /\.tag-input-wrap input:focus-visible/);
  assert.doesNotMatch(css, /outline:\s*none/);
  assert.match(css, /\.table tbody tr:focus-within \.actions/);
  assert.match(css, /\.table \.actions:focus-within/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation-duration/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*transition-duration/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*scroll-behavior:\s*auto/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /\.skip-link/);
  assert.match(css, /\.sr-only/);
});

test('la estructura de la interfaz incluye los apaños de la fase 1', () => {
  const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
  const sidebar = readFileSync(join(root, 'src/components/Sidebar.tsx'), 'utf8');
  const trades = readFileSync(join(root, 'src/components/TradesTable.tsx'), 'utf8');
  const instruments = readFileSync(join(root, 'src/views/Instruments.tsx'), 'utf8');

  assert.match(app, /Saltar al contenido/);
  assert.match(app, /href="#main"/);
  assert.match(app, /id="main"/);
  assert.match(app, /tabIndex=\{-1\}/);
  assert.match(app, /document\.title/);
  assert.match(app, /headingRef\.current\?\.focus\(\)/);

  assert.match(sidebar, /<nav className="sidebar-nav" aria-label="Secciones">/);
  assert.match(sidebar, /aria-current=\{isCurrent \? 'page' : undefined\}/);
  assert.match(sidebar, /aria-hidden="true"/);

  assert.match(trades, /<caption className="sr-only">/);
  assert.match(trades, /scope="col"/);
  assert.match(trades, /Acciones/);
  assert.match(instruments, /<caption className="sr-only">Catálogo de instrumentos<\/caption>/);
  assert.match(instruments, /Acciones/);
});
