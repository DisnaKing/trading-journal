#!/usr/bin/env node
/* Comprueba que electron-builder ha dejado lo que electron-updater necesita. */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'release';
if (!existsSync(dir)) {
  console.error(`No existe la carpeta ${dir}.`);
  process.exit(1);
}

const files = readdirSync(dir);
const exe = files.find((name) => name.endsWith('.exe') && !name.includes('unpacked'));
const blockmap = files.find((name) => name.endsWith('.exe.blockmap'));
const latest = files.find((name) => name === 'latest.yml');

const missing = [];
if (!exe) missing.push('instalador .exe');
if (!blockmap) missing.push('fichero .exe.blockmap');
if (!latest) missing.push('latest.yml');
if (missing.length) {
  console.error(`Faltan artefactos de actualización en ${dir}: ${missing.join(', ')}.`);
  console.error(`Hay: ${files.join(', ') || '(vacío)'}`);
  process.exit(1);
}

const yml = readFileSync(join(dir, latest), 'utf8');
if (!yml.includes(exe) && !yml.includes(exe.replace(/ /g, '-'))) {
  console.error(`latest.yml no menciona el instalador ${exe}.`);
  process.exit(1);
}

const unpackedUpdate = join(dir, 'win-unpacked', 'resources', 'app-update.yml');
if (!existsSync(unpackedUpdate)) {
  console.error('No se ha generado resources/app-update.yml dentro de win-unpacked.');
  process.exit(1);
}
const feed = readFileSync(unpackedUpdate, 'utf8');
if (!feed.includes('repo: trading-journal') || !feed.includes('owner: DisnaKing')) {
  console.error('app-update.yml no apunta a DisnaKing/trading-journal.');
  console.error(feed);
  process.exit(1);
}
if (feed.includes('trading-journal-releases')) {
  console.error('app-update.yml todavía apunta al repositorio de releases separado.');
  process.exit(1);
}
if (/token:/i.test(feed) || /ghp_/i.test(feed) || /github_pat_/i.test(feed)) {
  console.error('app-update.yml contiene un token. El instalador no puede llevar secretos.');
  process.exit(1);
}

console.log(`Paquete correcto: ${exe}, ${blockmap}, ${latest}.`);
