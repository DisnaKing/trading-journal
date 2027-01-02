/** Destino al que se puede devolver el foco al cerrar un dialogo. */
export type FocusTarget = {
  isConnected: boolean;
  focus: () => void;
};

let focusRestoreToken = 0;
let pendingRestores: FocusTarget[] = [];

/**
 * Un dialogo acaba de montarse. Cancela restauraciones pendientes para que
 * el doble montaje de StrictMode no robe el foco al dialogo recien abierto.
 */
export function claimDialogFocus() {
  focusRestoreToken++;
  pendingRestores = [];
}

/**
 * Devuelve el foco al control de origen. Si varios dialogos se desmontan a la
 * vez, el ultimo origen puede haber desaparecido; entonces se usa el anterior
 * que siga conectado.
 */
export function restoreOpener(opener: FocusTarget | null) {
  const token = ++focusRestoreToken;
  if (opener) pendingRestores.push(opener);
  queueMicrotask(() => {
    if (token !== focusRestoreToken) return;
    const target = [...pendingRestores].reverse().find((item) => item.isConnected);
    pendingRestores = [];
    target?.focus();
  });
}

/** Reinicia el estado compartido. Solo para tests. */
export function resetFocusRestoreForTests() {
  focusRestoreToken = 0;
  pendingRestores = [];
}
