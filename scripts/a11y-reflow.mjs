import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.A11Y_BASE_URL || 'http://127.0.0.1:5173';

const VIEWS = [
  'Resumen',
  'Operaciones',
  'Estadísticas',
  'Cuentas',
  'Estrategias',
  'Instrumentos',
  'Backtesting',
  'Diario',
  'Ajustes',
];
const SCALES = [100, 125, 150];
const SIZES = [
  { width: 1080, height: 720 },
  { width: 1280, height: 800 },
];

async function waitForServer(url, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* el servidor aun no escucha */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No responde ${url}`);
}

async function ensureServer() {
  try {
    const response = await fetch(BASE);
    if (response.ok) return null;
  } catch {
    /* arrancar Vite */
  }
  const child = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
    stdio: 'ignore',
    detached: false,
  });
  await waitForServer(BASE);
  return child;
}

function measure() {
  const main = document.querySelector('.main');
  const topbar = document.querySelector('.topbar');
  const doc = document.documentElement;
  const wraps = [...document.querySelectorAll('.table-wrap')].map((wrap) => ({
    scroll: wrap.scrollWidth - wrap.clientWidth,
  }));
  return {
    doc: doc.scrollWidth - doc.clientWidth,
    main: main.scrollWidth - main.clientWidth,
    mainScrollLeft: main.scrollLeft,
    topLeft: Math.round(topbar.getBoundingClientRect().left),
    tableScroll: wraps.some((wrap) => wrap.scroll > 1),
  };
}

const server = await ensureServer();
const browser = await chromium.launch({
  executablePath: fs.existsSync('/usr/local/bin/google-chrome') ? '/usr/local/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--disable-gpu'],
});

const failures = [];
let checked = 0;

try {
  for (const size of SIZES) {
    const context = await browser.newContext({ viewport: size });
    const page = await context.newPage();
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('button', { name: 'Generar datos de ejemplo' }).click();
    await page.waitForTimeout(300);

    for (const scale of SCALES) {
      await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Ajustes', exact: true }).click();
      await page.getByLabel('Tamaño de la interfaz').fill(String(scale));
      await page.waitForTimeout(150);

      for (const view of VIEWS) {
        await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: view, exact: true }).click();
        await page.waitForTimeout(180);
        const before = await page.evaluate(measure);
        await page.evaluate(() => {
          const main = document.querySelector('.main');
          main.scrollLeft = 40;
        });
        const after = await page.evaluate(measure);
        checked += 1;
        const label = `${size.width}x${size.height} ${scale}% ${view}`;
        if (before.doc > 1 || before.main > 1) {
          failures.push(`${label}: desborde documento ${before.doc}px, main ${before.main}px`);
        }
        if (after.mainScrollLeft > 0 || after.topLeft !== before.topLeft) {
          failures.push(`${label}: la barra superior se desplaza con el area principal`);
        }
        console.log(
          `${before.doc <= 1 && before.main <= 1 && after.mainScrollLeft === 0 ? 'ok' : 'FAIL'} ${label}` +
            (before.tableScroll ? ' (tabla con scroll interno)' : '')
        );
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.kill();
}

if (failures.length) {
  console.error(`reflow: ${failures.length} fallos de ${checked}`);
  for (const failure of failures) console.error(failure);
  process.exit(1);
}

console.log(`reflow: ${checked} combinaciones sin desborde horizontal`);
