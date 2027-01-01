const test = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('../package.json');

test('el instalador no borra %APPDATA%\\Trading Journal al desinstalar', () => {
  assert.equal(pkg.build.appId, 'com.disnaking.tradingjournal');
  assert.equal(pkg.build.productName, 'Trading Journal');
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall, false);
  assert.equal(pkg.build.nsis.differentialPackage, true);
});

test('las actualizaciones se publican en el repositorio público, sin token embebido', () => {
  assert.deepEqual(pkg.build.publish, {
    provider: 'github',
    owner: 'DisnaKing',
    repo: 'trading-journal',
    releaseType: 'release',
    private: false,
  });
  assert.equal(pkg.build.publish.token, undefined);
  assert.ok(pkg.dependencies['electron-updater']);
});
