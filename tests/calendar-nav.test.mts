import test from 'node:test';
import assert from 'node:assert/strict';
import { equivalentDay, moveMonthDay } from '../src/lib/calendarNav.ts';

const january = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);

test('al cambiar de mes el foco cae en el mismo dia, o en el ultimo si no existe', () => {
  assert.equal(equivalentDay('2027-01-09', 2027, 1), '2027-02-09');
  assert.equal(equivalentDay('2027-01-31', 2027, 1), '2027-02-28');
  assert.equal(equivalentDay('2027-03-31', 2027, 1), '2027-02-28');
  assert.equal(equivalentDay('2028-01-31', 2028, 1), '2028-02-29');
});

test('las flechas, Home y End solo calculan el dia que recibe el foco', () => {
  assert.equal(moveMonthDay(january, '2027-01-09', 'ArrowRight', 2027, 0), '2027-01-10');
  assert.equal(moveMonthDay(january, '2027-01-09', 'ArrowDown', 2027, 0), '2027-01-16');
  assert.equal(moveMonthDay(january, '2027-01-09', 'Home', 2027, 0), '2027-01-04');
  assert.equal(moveMonthDay(january, '2027-01-09', 'End', 2027, 0), '2027-01-10');
  assert.equal(moveMonthDay(january, '2027-01-01', 'ArrowLeft', 2027, 0), '2027-01-01');
  assert.equal(moveMonthDay(january, '2027-01-09', 'Enter', 2027, 0), null);
});
