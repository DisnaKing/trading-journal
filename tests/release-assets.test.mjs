import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPublishedRelease, missingAssets } from '../scripts/release-assets.mjs';

const complete = {
  id: 1,
  tag_name: 'v1.2.0',
  draft: false,
  assets: [
    { name: 'latest.yml' },
    { name: 'Trading-Journal-Setup-1.2.0.exe' },
    { name: 'Trading-Journal-Setup-1.2.0.exe.blockmap' },
  ],
};

test('una release completa cuenta como publicada', () => {
  const result = assessPublishedRelease([complete], '1.2.0');
  assert.equal(result.ok, true);
  assert.equal(result.published, true);
});

test('dos releases con la misma etiqueta no se dan por buenas', () => {
  const result = assessPublishedRelease(
    [complete, { ...complete, id: 2, assets: [{ name: 'Trading-Journal-Setup-1.2.0.exe.blockmap' }] }],
    '1.2.0'
  );
  assert.equal(result.ok, false);
  assert.match(result.reason, /2 releases/);
});

test('si falta el blockmap la release está incompleta', () => {
  const partial = { ...complete, assets: complete.assets.filter((a) => !a.name.endsWith('.blockmap')) };
  assert.deepEqual(missingAssets(partial, '1.2.0'), ['Trading-Journal-Setup-1.2.0.exe.blockmap']);
  const result = assessPublishedRelease([partial], '1.2.0');
  assert.equal(result.ok, false);
  assert.match(result.reason, /blockmap/);
});
