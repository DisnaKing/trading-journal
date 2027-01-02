import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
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
  updateSessionDraft,
  validateTradeStep,
  type StepValidationInput,
  type WizardSession,
} from '../src/lib/tradeWizard.ts';

const ready: StepValidationInput = {
  symbol: 'NQ',
  openedAt: '2026-12-31T15:35',
  closedAt: '2026-12-31T15:52',
  stillOpen: false,
  hasInvalidNumbers: false,
};

test('el paso Operación exige el símbolo y Ejecución exige la apertura', () => {
  assert.equal(validateTradeStep(1, { ...ready, symbol: '  ' }).ok, false);
  assert.equal(validateTradeStep(1, ready).ok, true);
  assert.equal(validateTradeStep(2, { ...ready, openedAt: '' }).ok, false);
  assert.equal(validateTradeStep(2, { ...ready, hasInvalidNumbers: true }).ok, false);
  const earlyClose = validateTradeStep(2, { ...ready, closedAt: '2026-12-31T15:00' });
  assert.equal(earlyClose.ok, false);
  if (!earlyClose.ok) assert.equal(earlyClose.field, 'closedAt');
  assert.equal(validateTradeStep(2, { ...ready, stillOpen: true, closedAt: '2026-12-31T15:00' }).ok, true);
  assert.equal(requiredFieldsReady(ready), true);
  assert.equal(canSaveTrade({ ...ready, symbol: '' }), false);
});

test('Siguiente no avanza si el paso actual no es válido', () => {
  const blocked = advanceWizard(initialNav(), { ...ready, symbol: '' });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.error.field, 'symbol');

  const first = advanceWizard(initialNav(), ready);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.deepEqual(first.nav, { step: 2, maxVisited: 2 });

  const second = advanceWizard(first.nav, { ...ready, openedAt: '' });
  assert.equal(second.ok, false);
});

test('al crear solo se pueden revisitar pasos ya vistos; al editar se salta a cualquiera', () => {
  const start = initialNav();
  assert.equal(canOpenStep(2, start, false), false);
  assert.equal(canOpenStep(2, start, true), true);

  const visited = { step: 2 as const, maxVisited: 2 as const };
  assert.equal(canOpenStep(1, visited, false), true);
  assert.equal(canOpenStep(3, visited, false), false);

  const jumpAhead = jumpWizard(visited, 4, false, ready);
  assert.equal(jumpAhead.ok, false);

  const editJump = jumpWizard(start, 5, true, ready);
  assert.equal(editJump.ok, true);
  if (editJump.ok) assert.equal(editJump.nav.step, 5);

  const back = retreatWizard(visited);
  assert.deepEqual(back, { step: 1, maxVisited: 2 });
});

test('saltar hacia delante revalida los pasos intermedios', () => {
  const nav = { step: 1 as const, maxVisited: 3 as const };
  const blocked = jumpWizard(nav, 3, false, { ...ready, openedAt: '' });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.step, 2);
    assert.equal(blocked.error.field, 'openedAt');
  }
});

test('el borrador se conserva al cambiar de paso', () => {
  let session: WizardSession<{ symbol: string; notes: string; tags: string[] }> = {
    nav: initialNav(),
    draft: { symbol: '', notes: '', tags: [] },
  };
  session = updateSessionDraft(session, { symbol: 'NQ' });
  const next = advanceWizard(session.nav, ready);
  assert.equal(next.ok, true);
  if (!next.ok) return;
  session = { ...session, nav: next.nav };
  session = updateSessionDraft(session, { notes: 'Ruptura limpia', tags: ['FVG'] });
  session = { ...session, nav: retreatWizard(session.nav) };
  assert.equal(session.draft.symbol, 'NQ');
  assert.equal(session.draft.notes, 'Ruptura limpia');
  assert.deepEqual(session.draft.tags, ['FVG']);
  assert.equal(draftsEqual(session.draft, { symbol: 'NQ', notes: 'Ruptura limpia', tags: ['FVG'] }), true);
});

test('el anuncio del paso y el origen manual o importado quedan en texto', () => {
  assert.equal(stepAnnouncement(2), 'Paso 2 de 5: Ejecución');
  assert.equal(resultOriginLabel({ manual: false, imported: true }), null);
  assert.equal(resultOriginLabel({ manual: true, imported: false }), 'manual');
  assert.equal(resultOriginLabel({ manual: true, imported: true }), 'importado');
});

test('el formulario de operación expone el asistente accesible', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const form = readFileSync(join(root, 'src/components/TradeForm.tsx'), 'utf8');
  assert.match(form, /<ol className="trade-wizard-steps">/);
  assert.match(form, /aria-current=\{nav\.step === item\.id \? 'step' : undefined\}/);
  assert.match(form, /role="status"/);
  assert.match(form, /Paso \{nav\.step\} de 5/);
  assert.match(form, /Anterior/);
  assert.match(form, /Siguiente/);
  assert.match(form, /Ajustar manualmente/);
  assert.match(form, /usePasteImages/);
});
