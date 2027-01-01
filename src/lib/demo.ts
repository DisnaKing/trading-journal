import type { Account, Backtest, Block, Database, Journal, Strategy, Trade } from '../types';
import { nowIso, uid } from './id';
import { toDayKey } from './calc';

/* Datos de ejemplo para ver la aplicacion llena sin tener que teclear nada.
   Se generan con una semilla fija, asi que siempre salen los mismos. */

function makeRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const SYMBOLS = ['NQ', 'ES', 'EURUSD', 'GBPUSD', 'XAUUSD'];

/** Precios y multiplicadores alineados con el catálogo, para que MAE/MFE y el riesgo cuadren. */
const SPECS: Record<string, { entry: number; decimals: number; point: number; stop: number }> = {
  NQ: { entry: 18000, decimals: 2, point: 20, stop: 12 },
  ES: { entry: 5000, decimals: 2, point: 50, stop: 4 },
  EURUSD: { entry: 1.085, decimals: 5, point: 100_000, stop: 0.0012 },
  GBPUSD: { entry: 1.265, decimals: 5, point: 100_000, stop: 0.0014 },
  XAUUSD: { entry: 2320, decimals: 2, point: 100, stop: 4 },
};
const STRATEGIES = ['Ruptura de rango', 'Reversión a la media', 'Continuación de tendencia', 'FVG'];
const TAGS = ['disciplina', 'sobreoperar', 'buena-entrada', 'stop-ajustado', 'noticia', 'paciencia'];
const SESSIONS: Trade['session'][] = ['londres', 'ny', 'asia'];

function pick<T>(random: () => number, list: T[]): T {
  return list[Math.floor(random() * list.length)];
}

function buildTrades(
  random: () => number,
  target: { accountId: string | null; backtestId: string | null },
  count: number,
  daysBack: number,
  winRate: number,
  strategy?: Strategy
): Trade[] {
  const trades: Trade[] = [];
  const today = new Date();

  for (let i = 0; i < count; i++) {
    const daysAgo = Math.floor(random() * daysBack);
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
    // Los fines de semana no se opera.
    if (date.getDay() === 0 || date.getDay() === 6) continue;

    const hour = 8 + Math.floor(random() * 9);
    const minute = Math.floor(random() * 60);
    const pad = (n: number) => String(n).padStart(2, '0');
    const openedAt = `${toDayKey(date)}T${pad(hour)}:${pad(minute)}`;
    const holdMinutes = 5 + Math.floor(random() * 180);
    const closeDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute + holdMinutes);
    const closedAt = `${toDayKey(closeDate)}T${pad(closeDate.getHours())}:${pad(closeDate.getMinutes())}`;

    const symbol = pick(random, SYMBOLS);
    const spec = SPECS[symbol];
    const direction = random() > 0.5 ? 'long' : 'short';
    const quantity = 1 + Math.floor(random() * 3);
    const entryPrice = Number((spec.entry + (random() - 0.5) * spec.stop * 8).toFixed(spec.decimals));
    const stopDistance = Number((spec.stop * (0.8 + random() * 0.5)).toFixed(spec.decimals));
    const plannedRR = 1.2 + random() * 2;
    const sign = direction === 'long' ? 1 : -1;
    const stopLoss = Number((entryPrice - sign * stopDistance).toFixed(spec.decimals));
    const takeProfit = Number((entryPrice + sign * stopDistance * plannedRR).toFixed(spec.decimals));
    const risk = Number((stopDistance * quantity * spec.point).toFixed(2));
    const won = random() < winRate;
    // Las ganadoras rinden entre 1R y 3R; las perdedoras pierden entre 0,4R y 1,1R.
    const r = won ? 1 + random() * 2 : -(0.4 + random() * 0.7);
    const fees = Number((2 + random() * 6).toFixed(2));
    const pnl = Number((risk * r - fees).toFixed(2));
    const exitMove = stopDistance * Math.abs(r);
    const exitPrice = Number((entryPrice + sign * (won ? exitMove : -exitMove)).toFixed(spec.decimals));
    const maeFrac = won ? 0.25 + random() * 0.55 : 0.7 + random() * 0.45;
    const mfeFrac = Math.max(Math.abs(r), 0.4) + random() * 0.6;
    let maePrice = Number((entryPrice - sign * stopDistance * maeFrac).toFixed(spec.decimals));
    let mfePrice = Number((entryPrice + sign * stopDistance * mfeFrac).toFixed(spec.decimals));
    // El MAE no puede ser menor que la pérdida realizada, ni el MFE menor que la ganancia realizada.
    if (direction === 'long') {
      maePrice = Math.min(maePrice, entryPrice, exitPrice);
      mfePrice = Math.max(mfePrice, entryPrice, exitPrice);
    } else {
      maePrice = Math.max(maePrice, entryPrice, exitPrice);
      mfePrice = Math.min(mfePrice, entryPrice, exitPrice);
    }
    maePrice = Number(maePrice.toFixed(spec.decimals));
    mfePrice = Number(mfePrice.toFixed(spec.decimals));

    // Se siguen más pasos del plan en las operaciones ganadoras: es
    // justo la relación que la sección de disciplina debería enseñar.
    let stepsFollowed: string[] = [];
    if (strategy) {
      const chance = won ? 0.92 : 0.6;
      stepsFollowed = strategy.steps.filter(() => random() < chance).map((s) => s.id);
    }

    trades.push({
      id: uid('trd'),
      accountId: target.accountId,
      backtestId: target.backtestId,
      symbol,
      direction,
      openedAt,
      closedAt,
      quantity,
      entryPrice,
      exitPrice,
      stopLoss,
      takeProfit,
      pnl,
      fees,
      riskAmount: risk,
      strategy: strategy ? strategy.name : pick(random, STRATEGIES),
      strategyId: strategy ? strategy.id : null,
      stepsFollowed,
      stepsTotal: strategy ? strategy.steps.length : 0,
      session: pick(random, SESSIONS),
      tags: random() > 0.6 ? [pick(random, TAGS)] : [],
      mistakeTags: !won && random() > 0.55 ? [pick(random, ['FOMO', 'Revancha', 'Stop movido', 'Salida temprana'])] : [],
      emotionBefore: pick(random, ['Calma', 'Confianza', 'Ansiedad', 'FOMO', 'Neutral']),
      emotionAfter: won ? pick(random, ['Calma', 'Confianza', 'Euforia']) : pick(random, ['Frustración', 'Miedo', 'Neutral']),
      maePrice,
      mfePrice,
      execution: 1 + Math.floor(random() * 5),
      notes: '',
      images: [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }

  return trades;
}

function block(type: Block['type'], extra: Partial<Block> = {}): Block {
  return { id: uid('blk'), type, ...extra };
}

export function seedDemoData(db: Database): Database {
  const random = makeRandom(20260920);

  const strategy: Strategy = {
    id: uid('str'),
    name: 'Ruptura del rango asiático',
    description:
      'Marco el máximo y el mínimo de la sesión asiática y opero la primera ruptura limpia en la apertura de Londres, con el stop al otro extremo del rango.',
    markets: 'NQ, ES, EURUSD',
    timeframe: '5m',
    steps: [
      { id: uid('stp'), text: 'He marcado el rango asiático antes de la apertura', critical: true },
      { id: uid('stp'), text: 'He comprobado que no hay noticias de alto impacto', critical: false },
      { id: uid('stp'), text: 'La ruptura cierra fuera del rango, no solo lo toca', critical: true },
      { id: uid('stp'), text: 'El stop va al extremo opuesto del rango', critical: true },
      { id: uid('stp'), text: 'El objetivo está al menos a 2R', critical: false },
      { id: uid('stp'), text: 'He anotado el riesgo en euros antes de entrar', critical: false },
    ],
    risk: {
      maxRiskPerTradePct: 1.5,
      maxRiskPerTradeAmount: null,
      minRiskReward: 2,
      maxTradesPerDay: 3,
      maxDailyLossPct: 3,
      maxConsecutiveLosses: 2,
    },
    color: '#39ff14',
    archived: false,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  const account: Account = {
    id: uid('acc'),
    name: 'Cuenta de ejemplo',
    broker: 'Broker de prueba',
    currency: 'EUR',
    initialBalance: 10000,
    kind: 'real',
    color: '#3d9bff',
    strategyId: strategy.id,
    profitTarget: null,
    maxDrawdown: null,
    notes: 'Cuenta generada automáticamente para ver la aplicación con datos.',
    archived: false,
    createdAt: nowIso(),
  };

  const backtest: Backtest = {
    id: uid('bt'),
    name: 'Ruptura del rango asiático — NQ',
    strategy: 'Ruptura de rango',
    instrument: 'NQ',
    timeframe: '5m',
    periodFrom: '2026-01-01',
    periodTo: '2026-06-30',
    startingBalance: 10000,
    currency: 'EUR',
    riskPerTrade: 1,
    status: 'completada',
    hypothesis:
      'Si el precio rompe el rango de la sesión asiática en la apertura de Londres y el stop va al otro extremo del rango, la esperanza debería ser positiva.',
    conclusion:
      'Funciona mejor los martes y miércoles. Los lunes el rango es demasiado estrecho y salta el stop con frecuencia.',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  const liveTrades = buildTrades(random, { accountId: account.id, backtestId: null }, 120, 92, 0.48, strategy);
  const backtestTrades = buildTrades(random, { accountId: null, backtestId: backtest.id }, 70, 180, 0.45);

  const today = new Date();
  const dayKeyOf = (offset: number) =>
    toDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset));

  const journals: Journal[] = [
    {
      id: uid('jrn'),
      title: 'Mi plan de trading',
      date: dayKeyOf(30),
      accountId: account.id,
      mood: 4,
      tags: ['plan', 'reglas'],
      preSession: [],
      pinned: true,
      blocks: [
        block('heading', { text: 'Condiciones para operar' }),
        block('checklist', {
          items: [
            { id: uid('itm'), text: 'He marcado los niveles antes de la apertura', done: true },
            { id: uid('itm'), text: 'Hay un rango claro de la sesión asiática', done: true },
            { id: uid('itm'), text: 'No hay noticias de alto impacto en la próxima hora', done: false },
          ],
        }),
        block('heading', { text: 'Gestión del riesgo' }),
        block('checklist', {
          items: [
            { id: uid('itm'), text: 'Riesgo máximo del 1 % por operación', done: true },
            { id: uid('itm'), text: 'Máximo 3 operaciones al día', done: true },
            { id: uid('itm'), text: 'Si pierdo un 2 % en el día, cierro la plataforma', done: true },
          ],
        }),
        block('quote', { text: 'No se trata de acertar, se trata de perder poco cuando me equivoco.' }),
      ],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    {
      id: uid('jrn'),
      title: 'Revisión de la semana',
      date: dayKeyOf(7),
      accountId: account.id,
      mood: 3,
      tags: ['revisión', 'sobreoperar'],
      preSession: [],
      pinned: false,
      blocks: [
        block('heading', { text: 'Números de la semana' }),
        block('text', {
          text: 'Semana positiva pero irregular. El martes me salí del plan y operé tres veces seguidas después de una pérdida, recuperando por suerte y no por método.',
        }),
        block('heading', { text: 'Patrones que se repiten' }),
        block('text', {
          text: 'Después de una operación perdedora tiendo a buscar la revancha en los siguientes quince minutos. Es la fuga de dinero más clara que tengo.',
        }),
        block('heading', { text: 'Objetivos para la semana que viene' }),
        block('checklist', {
          items: [
            { id: uid('itm'), text: 'Diez minutos de pausa obligatoria tras cada pérdida', done: false },
            { id: uid('itm'), text: 'Anotar el riesgo antes de entrar, sin excepciones', done: false },
          ],
        }),
      ],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    {
      id: uid('jrn'),
      title: 'Sesión de hoy',
      date: dayKeyOf(1),
      accountId: account.id,
      mood: 5,
      tags: ['paciencia'],
      preSession: [
        { id: 'pre_news', text: 'He revisado el calendario económico', done: true },
        { id: 'pre_levels', text: 'He marcado los niveles del día', done: true },
        { id: 'pre_risk', text: 'He definido el riesgo máximo de la jornada', done: true },
        { id: 'pre_mood', text: 'He anotado cómo me siento antes de operar', done: false },
        { id: 'pre_ready', text: 'Plataforma y gráficos listos', done: true },
      ],
      pinned: false,
      blocks: [
        block('text', {
          text: 'Solo una operación en todo el día y era la buena. Esperé a que el precio volviera al nivel en lugar de perseguirlo. Así es como quiero operar siempre.',
        }),
        block('heading', { text: 'Lo que hice bien' }),
        block('checklist', {
          items: [
            { id: uid('itm'), text: 'Respeté el stop inicial', done: true },
            { id: uid('itm'), text: 'No operé fuera de mi horario', done: true },
          ],
        }),
      ],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
  ];

  return {
    ...db,
    accounts: [...db.accounts, account],
    strategies: [...db.strategies, strategy],
    trades: [...db.trades, ...liveTrades, ...backtestTrades],
    missedTrades: [
      ...(db.missedTrades ?? []),
      {
        id: uid('msd'),
        accountId: account.id,
        symbol: 'NQ',
        direction: 'long',
        seenAt: `${dayKeyOf(2)}T15:40`,
        strategy: strategy.name,
        strategyId: strategy.id,
        session: 'ny',
        entryPrice: 18120,
        stopLoss: 18090,
        takeProfit: 18180,
        outcome: 'objetivo',
        hypotheticalR: 2,
        reason: 'Dudé tras una pérdida anterior',
        notes: 'El setup era el del plan; no entré por miedo.',
        tags: [],
        images: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
    ],
    backtests: [...db.backtests, backtest],
    journals: [...db.journals, ...journals],
    instruments: db.instruments ?? [],
    csvMappings: db.csvMappings ?? [],
  };
}
