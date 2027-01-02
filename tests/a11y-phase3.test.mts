import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

test('las tablas ordenan con botones y abren la fila desde la primera celda', () => {
  const table = read('src/components/TradesTable.tsx');
  const trades = read('src/views/Trades.tsx');
  assert.match(table, /aria-sort=/);
  assert.match(table, /className="th-sort"/);
  assert.match(table, /className="row-open"/);
  assert.match(trades, /className="row-open"/);
});

test('las tarjetas del diario separan abrir y destacar', () => {
  const journals = read('src/views/Journals.tsx');
  const css = read('src/styles.css');
  assert.match(journals, /<article className="journal-card">/);
  assert.match(journals, /className="journal-open"/);
  assert.doesNotMatch(journals, /role="button"/);
  assert.match(css, /\.journal-open::after/);
  assert.match(css, /\.journal-card \.btn-icon/);
});

test('el calendario es una rejilla navegable y los dias de otro mes no se atenuan', () => {
  const calendar = read('src/components/Calendar.tsx');
  const css = read('src/styles.css');
  assert.match(calendar, /role="grid"/);
  assert.match(calendar, /role="gridcell"/);
  assert.match(calendar, /PageUp/);
  assert.match(calendar, /PageDown/);
  assert.match(calendar, /className="sr-only">\{description\}/);
  assert.match(calendar, /fuera de este mes/);
  assert.match(calendar, /shift\(-1, true\)/);
  assert.match(calendar, /shift\(1, true\)/);
  assert.match(calendar, /if \(!node\) return;/);
  assert.doesNotMatch(calendar, /onSelectDay\(next\)/);
  assert.doesNotMatch(calendar, /useMemo\(\(\) => weeks, \[weeks\]\)/);
  assert.match(calendar, /const monthDays = useMemo/);
  assert.doesNotMatch(css, /\.cal-cell\.out \{\s*opacity:/);
});

test('la curva, los limites y las capturas tienen nombre y datos', () => {
  const charts = read('src/components/Charts.tsx');
  const day = read('src/components/DayPanel.tsx');
  const detail = read('src/views/TradeDetail.tsx');
  assert.match(charts, /role="slider"/);
  assert.match(charts, /máxima caída/);
  assert.match(charts, /Ver datos de la curva/);
  assert.match(charts, /key=\{`\$\{index\}-\$\{point\.day\}`\}/);
  assert.doesNotMatch(charts, /key=\{point\.day\}/);
  assert.match(charts, /aria-live="polite"/);
  assert.match(charts, /aria-atomic="true"/);
  assert.match(day, /role="meter"/);
  assert.match(day, /aria-valuetext=\{limit\.detail\}/);
  assert.match(detail, /alt=\{`Captura \$\{index \+ 1\} de \$\{trade\.symbol\}`\}/);
});
