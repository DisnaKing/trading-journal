import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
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

async function runAxe(page) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async () => {
    return await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
  });
}

function summarize(results) {
  return results.violations.flatMap((violation) =>
    violation.nodes.map((node) => ({
      id: violation.id,
      impact: violation.impact,
      target: node.target.join(' '),
      help: violation.help,
    }))
  );
}

const server = await ensureServer();
const browser = await chromium.launch({
  executablePath: fs.existsSync('/usr/local/bin/google-chrome') ? '/usr/local/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--disable-gpu'],
});

const findings = [];

try {
  for (const theme of ['dark', 'light']) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    await page.addInitScript((value) => localStorage.setItem('tj-theme', value), theme);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Ajustes', exact: true }).click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Generar datos de ejemplo' }).click();
    await page.waitForTimeout(400);

    for (const view of VIEWS) {
      await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: view, exact: true }).click();
      await page.waitForTimeout(250);
      const violations = summarize(await runAxe(page));
      for (const violation of violations) findings.push({ theme, view, ...violation });
    }

    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Diario', exact: true }).click();
    await page.locator('.journal-open').first().click();
    await page.waitForTimeout(250);
    for (const violation of summarize(await runAxe(page))) findings.push({ theme, view: 'Entrada del diario', ...violation });

    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Operaciones', exact: true }).click();
    await page.locator('table.table tbody tr').first().click();
    await page.waitForTimeout(250);
    for (const violation of summarize(await runAxe(page))) findings.push({ theme, view: 'Detalle de la operación', ...violation });

    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Operaciones', exact: true }).click();
    await page.getByRole('radio', { name: /No tomadas/ }).click();
    await page.waitForTimeout(250);
    for (const violation of summarize(await runAxe(page))) findings.push({ theme, view: 'Operaciones no tomadas', ...violation });

    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.kill();
}

if (findings.length) {
  console.error(`axe encontro ${findings.length} nodos`);
  for (const finding of findings) {
    console.error(`${finding.theme} · ${finding.view} · ${finding.id} · ${finding.target}`);
  }
  process.exit(1);
}

console.log('axe: 0 violaciones en modo navegador');
