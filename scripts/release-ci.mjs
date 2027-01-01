#!/usr/bin/env node
/* Orquesta el workflow de release: decidir, comprobar que el repo es público y etiquetar. */

import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { planRelease, versionFromTag, tagFromRef } from './release-plan.mjs';

const OWNER = 'DisnaKing';
const REPO = 'trading-journal';
const TOKEN_HELP =
  'Falta GITHUB_TOKEN. El workflow de release necesita permissions: contents: write y pasar ' +
  'GITHUB_TOKEN como GH_TOKEN a electron-builder. No hace falta ningún secreto extra.';

const command = process.argv[2] || 'plan';

function output(key, value) {
  const line = `${key}=${value}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  process.stdout.write(line);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readPackageVersion(raw) {
  return JSON.parse(raw).version;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function previousPackageVersion() {
  try {
    return readPackageVersion(git(['show', 'HEAD^:package.json']));
  } catch {
    return null;
  }
}

function localTagExists(version) {
  try {
    git(['rev-parse', '-q', '--verify', `refs/tags/v${version}`]);
    return true;
  } catch {
    return false;
  }
}

function token() {
  return (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
}

async function github(pathname, { allow404 = false } = {}) {
  const auth = token();
  if (!auth) fail(TOKEN_HELP);
  const response = await fetch(`https://api.github.com${pathname}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${auth}`,
      'User-Agent': 'trading-journal-release',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (allow404 && response.status === 404) return null;
  if (response.status === 401 || response.status === 403) {
    fail(
      `GITHUB_TOKEN no tiene acceso a ${OWNER}/${REPO} (HTTP ${response.status}). ` +
        'Comprueba que el job de publicación tiene permissions: contents: write.'
    );
  }
  if (!response.ok) {
    fail(`GitHub respondió HTTP ${response.status} al consultar ${pathname}.`);
  }
  return response.json();
}

async function requirePublicRepo() {
  if (!token()) fail(TOKEN_HELP);
  const repo = await github(`/repos/${OWNER}/${REPO}`, { allow404: true });
  if (!repo) {
    fail(`No se encuentra ${OWNER}/${REPO}.`);
  }
  if (repo.private) {
    fail(
      `${OWNER}/${REPO} sigue siendo privado. Hazlo público antes de publicar: si no, la aplicación ` +
        'instalada no podrá leer las releases ni actualizarse, porque no lleva ningún token.'
    );
  }
  console.log(`${OWNER}/${REPO} es público. Las actualizaciones no necesitan token en la aplicación.`);
}

async function releaseExists(version) {
  await requirePublicRepo();
  const release = await github(`/repos/${OWNER}/${REPO}/releases/tags/v${version}`, { allow404: true });
  return Boolean(release);
}

async function plan() {
  const ref = process.env.GITHUB_REF || '';
  const packageVersion = readPackageVersion(readFileSync('package.json', 'utf8'));
  const tag = tagFromRef(ref);
  const versionGuess = tag ? versionFromTag(tag) : packageVersion;
  const tagExists = versionGuess ? localTagExists(versionGuess) : false;

  const draft = planRelease({
    ref,
    packageVersion,
    previousPackageVersion: ref === 'refs/heads/main' ? previousPackageVersion() : null,
    releaseExists: false,
    tagExists,
  });

  if (!draft.ok) fail(draft.error);
  console.log(draft.reason);
  output('should_release', draft.shouldRelease ? 'true' : 'false');
  output('create_tag', draft.createTag ? 'true' : 'false');
  output('version', draft.version || '');
}

async function skipIfPublished() {
  const version = process.env.RELEASE_VERSION || readPackageVersion(readFileSync('package.json', 'utf8'));
  if (await releaseExists(version)) {
    console.log(`La versión ${version} ya está publicada; no se vuelve a subir.`);
    output('already_published', 'true');
    return;
  }
  output('already_published', 'false');
}

function remoteTagExists(version) {
  try {
    return Boolean(git(['ls-remote', '--tags', 'origin', `v${version}`]));
  } catch {
    return false;
  }
}

function createTag() {
  const version = process.env.RELEASE_VERSION || readPackageVersion(readFileSync('package.json', 'utf8'));
  const tag = `v${version}`;
  if (localTagExists(version) || remoteTagExists(version)) {
    console.log(`La etiqueta ${tag} ya existe.`);
    return;
  }
  execFileSync('git', ['config', 'user.name', 'github-actions[bot]']);
  execFileSync('git', ['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com']);
  execFileSync('git', ['tag', '-a', tag, '-m', `Trading Journal ${version}`]);
  execFileSync('git', ['push', 'origin', tag]);
  console.log(`Etiqueta ${tag} creada y subida.`);
}

const commands = {
  plan,
  'require-public': requirePublicRepo,
  'skip-if-published': skipIfPublished,
  'create-tag': createTag,
};
if (!commands[command]) fail(`Orden desconocida: ${command}`);
await commands[command]();
