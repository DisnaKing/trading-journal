import test from 'node:test';
import assert from 'node:assert/strict';
import { planRelease, versionFromTag } from '../scripts/release-plan.mjs';

test('lee la versión de una etiqueta vX.Y.Z', () => {
  assert.equal(versionFromTag('v1.2.0'), '1.2.0');
  assert.equal(versionFromTag('1.2.0'), null);
  assert.equal(versionFromTag('v1.2'), null);
});

test('en main no publica si la versión no cambia', () => {
  const plan = planRelease({
    ref: 'refs/heads/main',
    packageVersion: '1.2.0',
    previousPackageVersion: '1.2.0',
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.shouldRelease, false);
  assert.equal(plan.createTag, false);
});

test('en main publica y crea la etiqueta cuando sube la versión', () => {
  const plan = planRelease({
    ref: 'refs/heads/main',
    packageVersion: '1.3.0',
    previousPackageVersion: '1.2.0',
    tagExists: false,
    releaseExists: false,
  });
  assert.equal(plan.shouldRelease, true);
  assert.equal(plan.createTag, true);
  assert.equal(plan.version, '1.3.0');
});

test('en main no recrea la etiqueta si ya existe', () => {
  const plan = planRelease({
    ref: 'refs/heads/main',
    packageVersion: '1.3.0',
    previousPackageVersion: '1.2.0',
    tagExists: true,
    releaseExists: false,
  });
  assert.equal(plan.shouldRelease, true);
  assert.equal(plan.createTag, false);
});

test('no republica una versión que ya tiene release', () => {
  const fromMain = planRelease({
    ref: 'refs/heads/main',
    packageVersion: '1.3.0',
    previousPackageVersion: '1.2.0',
    releaseExists: true,
  });
  const fromTag = planRelease({
    ref: 'refs/tags/v1.3.0',
    packageVersion: '1.3.0',
    releaseExists: true,
  });
  assert.equal(fromMain.shouldRelease, false);
  assert.equal(fromTag.shouldRelease, false);
});

test('una etiqueta v* publica si coincide con package.json', () => {
  const plan = planRelease({
    ref: 'refs/tags/v1.2.0',
    packageVersion: '1.2.0',
    releaseExists: false,
  });
  assert.equal(plan.shouldRelease, true);
  assert.equal(plan.createTag, false);
  assert.equal(plan.version, '1.2.0');
});

test('falla si la etiqueta y package.json no coinciden', () => {
  const plan = planRelease({
    ref: 'refs/tags/v1.3.0',
    packageVersion: '1.2.0',
  });
  assert.equal(plan.ok, false);
  assert.match(plan.error, /no coincide/);
});

test('falla si la etiqueta no es vX.Y.Z', () => {
  const plan = planRelease({
    ref: 'refs/tags/vNext',
    packageVersion: '1.2.0',
  });
  assert.equal(plan.ok, false);
});
