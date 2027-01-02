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
  const wraps = [...document.querySelectorAll('.table-wrap, .calendar-wrap')].map((wrap) => ({
    scroll: wrap.scrollWidth - wrap.clientWidth,
  }));
  return {
    doc: doc.scrollWidth - doc.clientWidth,
    main: main.scrollWidth - main.clientWidth,
    mainScrollLeft: main.scrollLeft,
    topLeft: Math.round(topbar.getBoundingClientRect().left),
    innerScroll: wraps.some((wrap) => wrap.scroll > 1),
  };
}

function calendarClips() {
  const clips = [];
  const nodes = document.querySelectorAll(
    '.cal-money, .cal-money span, .cal-pct, .cal-trades, .cal-day, .cal-week-money, .cal-week-money span, .cal-week-sub, .cal-week-label'
  );
  for (const el of nodes) {
    const style = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const textWidth = range.getBoundingClientRect().width;
    const box = el.getBoundingClientRect();
    const clipped =
      el.scrollWidth > el.clientWidth + 1 ||
      el.scrollHeight > el.clientHeight + 1 ||
      textWidth > box.width + 1 ||
      (style.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1);
    const cell = el.closest('.cal-cell, .cal-week');
    const cellClipped = cell && cell.scrollWidth > cell.clientWidth + 1;
    if (clipped || cellClipped) clips.push(el.textContent.trim());
  }
  return clips;
}

function clippedText() {
  const clips = [];
  const main = document.querySelector('.main');
  for (const el of main.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('.table-wrap, .calendar-wrap, .sr-only, .journal-excerpt')) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const text = (el.childNodes.length && [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
      ? el.textContent.trim().replace(/\s+/g, ' ').slice(0, 48)
      : '';
    if (!text) continue;
    const hiddenX = style.overflowX === 'hidden' || style.overflowX === 'clip' || style.textOverflow === 'ellipsis';
    const hiddenY = style.overflowY === 'hidden' || style.overflowY === 'clip';
    if (hiddenX && el.scrollWidth > el.clientWidth + 1) clips.push(text);
    else if (hiddenY && el.scrollHeight > el.clientHeight + 1) clips.push(text);
  }
  return clips;
}

async function showCalendarMonth(page) {
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Resumen', exact: true }).click();
  await page.waitForTimeout(120);
  for (let i = 0; i < 4; i++) {
    const hasMoney = await page.locator('.cal-money').count();
    if (hasMoney > 8) return;
    await page.getByRole('button', { name: 'Mes anterior' }).click();
    await page.waitForTimeout(80);
  }
}

const server = await ensureServer();
const browser = await chromium.launch({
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
        const clips = await page.evaluate(clippedText);
        checked += 1;
        const label = `${size.width}x${size.height} ${scale}% ${view}`;
        if (before.doc > 1 || before.main > 1) {
          failures.push(`${label}: desborde documento ${before.doc}px, main ${before.main}px`);
        }
        if (after.mainScrollLeft > 0 || after.topLeft !== before.topLeft) {
          failures.push(`${label}: la barra superior se desplaza con el area principal`);
        }
        if (clips.length) failures.push(`${label}: texto recortado: ${clips.slice(0, 4).join(' | ')}`);

        let calendarNote = '';
        if (view === 'Resumen') {
          await showCalendarMonth(page);
          const months = [];
          for (let month = 0; month < 3; month++) {
            const calClips = await page.evaluate(calendarClips);
            const title = await page.locator('.month-title').textContent();
            if (calClips.length) failures.push(`${label} ${title}: calendario recorta ${calClips.slice(0, 4).join(', ')}`);
            months.push(`${title}:${calClips.length}`);
            await page.getByRole('button', { name: 'Mes anterior' }).click();
            await page.waitForTimeout(80);
          }
          calendarNote = ` calendario ${months.join(', ')}`;
        }

        const ok =
          before.doc <= 1 &&
          before.main <= 1 &&
          after.mainScrollLeft === 0 &&
          clips.length === 0 &&
          !failures.some((failure) => failure.startsWith(label));
        console.log(`${ok ? 'ok' : 'FAIL'} ${label}` + (before.innerScroll ? ' (scroll interno)' : '') + calendarNote);
      }
    }
    await context.close();
  }

  const extras = [
    {
      name: 'USD',
      patch: () => {
        const db = JSON.parse(localStorage.getItem('trading-journal-db'));
        for (const account of db.accounts) account.currency = 'USD';
        localStorage.setItem('trading-journal-db', JSON.stringify(db));
      },
      view: 'Resumen',
    },
    {
      name: 'importes grandes',
      patch: () => {
        const db = JSON.parse(localStorage.getItem('trading-journal-db'));
        for (const trade of db.trades) {
          if (typeof trade.pnl === 'number') trade.pnl = trade.pnl >= 0 ? 12500.5 : -12500.5;
        }
        localStorage.setItem('trading-journal-db', JSON.stringify(db));
      },
      view: 'Resumen',
    },
    {
      name: 'estrategia larga',
      patch: () => {
        const db = JSON.parse(localStorage.getItem('trading-journal-db'));
        const long = 'Ruptura del rango asiático con confirmación en la apertura de Londres';
        for (const strategy of db.strategies) strategy.name = long;
        for (const trade of db.trades) if (trade.strategy) trade.strategy = long;
        localStorage.setItem('trading-journal-db', JSON.stringify(db));
      },
      view: 'Operaciones',
    },
  ];

  for (const size of SIZES) {
    const context = await browser.newContext({ viewport: size });
    const page = await context.newPage();
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByRole('button', { name: 'Generar datos de ejemplo' }).click();
    await page.waitForFunction(() => Boolean(localStorage.getItem('trading-journal-db')));

    for (const extra of extras) {
      await page.evaluate(extra.patch);
      await page.reload({ waitUntil: 'networkidle' });
      for (const scale of SCALES) {
        await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Ajustes', exact: true }).click();
        await page.getByLabel('Tamaño de la interfaz').fill(String(scale));
        await page.waitForTimeout(120);
        await page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: extra.view, exact: true }).click();
        await page.waitForTimeout(150);
        const label = `${size.width}x${size.height} ${scale}% ${extra.name}`;
        const measured = await page.evaluate(measure);
        checked += 1;
        if (measured.doc > 1 || measured.main > 1) {
          failures.push(`${label}: desborde documento ${measured.doc}px, main ${measured.main}px`);
        }
        if (extra.view === 'Resumen') {
          await showCalendarMonth(page);
          for (let month = 0; month < 3; month++) {
            const calClips = await page.evaluate(calendarClips);
            const title = await page.locator('.month-title').textContent();
            if (calClips.length) failures.push(`${label} ${title}: calendario recorta ${calClips.slice(0, 4).join(', ')}`);
            await page.getByRole('button', { name: 'Mes anterior' }).click();
            await page.waitForTimeout(60);
          }
        }
        const ok = !failures.some((failure) => failure.startsWith(label));
        console.log(`${ok ? 'ok' : 'FAIL'} ${label}`);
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

console.log(`reflow: ${checked} combinaciones sin desborde ni texto recortado`);
