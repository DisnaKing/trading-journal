import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitCalendarMoney } from '../src/lib/format.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('el importe del calendario conserva el espacio antes de la moneda', () => {
  assert.deepEqual(splitCalendarMoney(10112, 'EUR'), {
    amount: '+10.112',
    symbol: '€',
    text: '+10.112 €',
  });
  assert.deepEqual(splitCalendarMoney(10112, 'USD'), {
    amount: '+10.112',
    symbol: 'US$',
    text: '+10.112 US$',
  });
  assert.equal(splitCalendarMoney(-67.89, 'EUR').text, '-67,89 €');
  assert.equal(splitCalendarMoney(-67.89, 'USD').text, '-67,89 US$');
  assert.match(splitCalendarMoney(10112, 'EUR').text, / €$/);
  assert.match(splitCalendarMoney(10112, 'USD').text, / US\$$/);
});

test('el calendario pinta el espacio antes del simbolo en todos los importes partidos', () => {
  const calendar = readFileSync(join(root, 'src/components/Calendar.tsx'), 'utf8');
  assert.match(calendar, /className="cal-space"> <\/span>/);
  assert.match(calendar, /className="cal-currency">\{symbol\}/);
  assert.equal(calendar.split('<CalendarMoney').length - 1, 3);
});
