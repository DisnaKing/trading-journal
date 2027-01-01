'use strict';

/** Textos de estado que enseña Ajustes. La lógica es pura para poder probarla. */

const STATUS_LABELS = {
  disabled: 'Las actualizaciones solo están disponibles en la aplicación instalada.',
  idle: '',
  checking: 'Buscando actualizaciones…',
  uptodate: 'Al día',
  available: 'Hay una versión nueva. Descargando…',
  downloading: 'Descargando',
  ready: 'Lista para instalar',
  error: 'Error',
};

function clampPercent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function describeUpdateStatus(state) {
  const status = state && state.status ? state.status : 'idle';
  if (status === 'downloading') {
    return `Descargando ${clampPercent(state.percent)} %`;
  }
  if (status === 'error') {
    const detail = state && state.error ? String(state.error) : 'No se ha podido comprobar si hay actualizaciones.';
    return `Error: ${detail}`;
  }
  if (status === 'ready' && state && state.availableVersion) {
    return `Lista para instalar (${state.availableVersion})`;
  }
  return STATUS_LABELS[status] || '';
}

function createUpdateState(partial = {}) {
  const state = {
    enabled: Boolean(partial.enabled),
    status: partial.status || (partial.enabled ? 'idle' : 'disabled'),
    currentVersion: partial.currentVersion || '',
    availableVersion: partial.availableVersion || null,
    percent: clampPercent(partial.percent),
    error: partial.error || null,
  };
  state.message = describeUpdateStatus(state);
  return state;
}

module.exports = {
  STATUS_LABELS,
  clampPercent,
  describeUpdateStatus,
  createUpdateState,
};
