import test from 'node:test';
import assert from 'node:assert/strict';
import { claimDialogFocus, resetFocusRestoreForTests, restoreOpener } from '../src/lib/focusRestore.ts';

function target(name: string, connected = true) {
  return {
    name,
    isConnected: connected,
    focused: false,
    focus() {
      this.focused = true;
    },
  };
}

async function flushRestore() {
  await new Promise<void>((resolve) => queueMicrotask(resolve));
}

test('al cerrar un dialogo el foco vuelve al control que lo abrio', async () => {
  resetFocusRestoreForTests();
  const opener = target('abrir');
  claimDialogFocus();
  restoreOpener(opener);
  await flushRestore();
  assert.equal(opener.focused, true);
});

test('si el Modal y su Lightbox se desmontan a la vez, el foco vuelve al control del Modal', async () => {
  resetFocusRestoreForTests();
  const modalOpener = target('nueva-operacion');
  const thumb = target('miniatura', false);
  claimDialogFocus();
  claimDialogFocus();
  // El Lightbox se desmonta despues del Modal: su miniatura ya no esta en el documento.
  restoreOpener(modalOpener);
  restoreOpener(thumb);
  await flushRestore();
  assert.equal(thumb.focused, false);
  assert.equal(modalOpener.focused, true);
});

test('StrictMode no devuelve el foco mientras el dialogo se vuelve a montar', async () => {
  resetFocusRestoreForTests();
  const opener = target('abrir');
  claimDialogFocus();
  restoreOpener(opener);
  claimDialogFocus();
  await flushRestore();
  assert.equal(opener.focused, false);
});
