/* Genera el instalador de Windows y lo deja en release/.
   Ejecutar con: npm run dist

   El empaquetado se hace en una carpeta temporal porque, al extraer los
   binarios de Electron dentro del proyecto, Windows suele mantener ficheros
   abiertos (antivirus, indexador) y el renombrado final falla con EPERM.
   Fuera del proyecto no ocurre, y aquí solo se copia el .exe ya terminado. */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const staging = join(tmpdir(), 'trading-journal-build');
const release = join(root, 'release');

if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });

const run = (command) => {
  const result = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run('npx vite build');
run(`npx electron-builder --win --publish never -c.directories.output=${JSON.stringify(staging)}`);

mkdirSync(release, { recursive: true });

const installers = readdirSync(staging).filter((file) => file.endsWith('.exe'));
if (installers.length === 0) {
  console.error('electron-builder no ha generado ningún instalador.');
  process.exit(1);
}

for (const file of installers) {
  const target = join(release, file);
  copyFileSync(join(staging, file), target);
  const mb = (statSync(target).size / 1024 / 1024).toFixed(0);
  console.log(`\nInstalador listo: release/${file} (${mb} MB)`);
}

rmSync(staging, { recursive: true, force: true });
