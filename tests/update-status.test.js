const test = require('node:test');
const assert = require('node:assert/strict');
const { describeUpdateStatus, createUpdateState, clampPercent } = require('../electron/update-status');

test('los estados de Ajustes salen en español', () => {
  assert.equal(describeUpdateStatus({ status: 'checking' }), 'Buscando actualizaciones…');
  assert.equal(describeUpdateStatus({ status: 'uptodate' }), 'Al día');
  assert.equal(describeUpdateStatus({ status: 'downloading', percent: 41.6 }), 'Descargando 42 %');
  assert.equal(describeUpdateStatus({ status: 'ready', availableVersion: '1.3.0' }), 'Lista para instalar (1.3.0)');
  assert.equal(describeUpdateStatus({ status: 'error', error: 'sin red' }), 'Error: sin red');
});

test('el porcentaje se queda entre 0 y 100', () => {
  assert.equal(clampPercent(-4), 0);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent('x'), 0);
});

test('createUpdateState rellena el mensaje y desactiva fuera de la app instalada', () => {
  const disabled = createUpdateState({ enabled: false, currentVersion: '1.2.0' });
  assert.equal(disabled.status, 'disabled');
  assert.match(disabled.message, /aplicación instalada/);

  const ready = createUpdateState({
    enabled: true,
    status: 'ready',
    currentVersion: '1.2.0',
    availableVersion: '1.3.0',
    percent: 100,
  });
  assert.equal(ready.message, 'Lista para instalar (1.3.0)');
});
