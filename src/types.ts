/* Modelo de datos de la aplicacion.
   Todo se guarda en un unico JSON en la carpeta de usuario de la app. */

export type Currency = 'EUR' | 'USD' | 'GBP';
export type AccountKind = 'real' | 'demo' | 'fondeo';
export type Direction = 'long' | 'short';
export type MarketSession = 'asia' | 'londres' | 'ny' | 'otra';

/* --------------------------- Estrategias --------------------------- */

/** Un paso del plan de ejecucion, que se marca al guardar cada operacion. */
export interface PlanStep {
  id: string;
  text: string;
  /** Un paso critico que te saltas cuenta como plan incumplido, aunque el resto esten marcados. */
  critical: boolean;
}

/**
 * Limites de gestion del riesgo. Todo es opcional: solo se comprueba
 * lo que rellenes. Los que se miden por operacion y los que se miden
 * por jornada se evaluan por separado.
 */
export interface RiskPlan {
  /** Riesgo maximo por operacion, en % del balance con el que empezo el dia. */
  maxRiskPerTradePct: number | null;
  /** Alternativa o complemento al anterior, en dinero. */
  maxRiskPerTradeAmount: number | null;
  /** Ratio beneficio/riesgo minimo que debe tener la operacion al planificarla. */
  minRiskReward: number | null;
  /** Numero maximo de operaciones al dia. */
  maxTradesPerDay: number | null;
  /** Perdida maxima en un dia, en % del balance con el que empezo la jornada. */
  maxDailyLossPct: number | null;
  /** Cuantas perdidas seguidas antes de parar por hoy. */
  maxConsecutiveLosses: number | null;
}

export interface Strategy {
  id: string;
  name: string;
  description: string;
  /** Mercados o instrumentos para los que esta pensada. */
  markets: string;
  timeframe: string;
  steps: PlanStep[];
  risk: RiskPlan;
  color: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_RISK_PLAN: RiskPlan = {
  maxRiskPerTradePct: null,
  maxRiskPerTradeAmount: null,
  minRiskReward: null,
  maxTradesPerDay: null,
  maxDailyLossPct: null,
  maxConsecutiveLosses: null,
};

export interface Account {
  id: string;
  name: string;
  broker: string;
  currency: Currency;
  initialBalance: number;
  kind: AccountKind;
  color: string;
  /** La estrategia que se opera en esta cuenta. Una sola. */
  strategyId: string | null;
  /** Solo informativo, para cuentas de fondeo. */
  profitTarget?: number | null;
  maxDrawdown?: number | null;
  notes?: string;
  archived: boolean;
  createdAt: string;
}

export interface Trade {
  id: string;
  /** Un trade pertenece a una cuenta o a una sesion de backtesting, nunca a ambas. */
  accountId: string | null;
  backtestId: string | null;

  symbol: string;
  direction: Direction;
  /** Fecha y hora de apertura en formato ISO local: 2026-09-20T14:30 */
  openedAt: string;
  closedAt: string | null;

  quantity: number;
  entryPrice: number;
  exitPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;

  /** Resultado neto en la moneda de la cuenta (comisiones ya descontadas). */
  pnl: number;
  fees: number;
  /** Riesgo asumido en dinero; permite calcular el multiplo de R. */
  riskAmount: number | null;

  /** Nombre de la estrategia. Se guarda siempre, aunque no venga de una definida. */
  strategy: string;
  /** Estrategia definida en la sección Estrategias, si la operación viene de una. */
  strategyId: string | null;
  /** Ids de los pasos del plan que se marcaron al guardar la operación. */
  stepsFollowed: string[];
  /** Cuántos pasos tenía el plan en ese momento, para que el % no cambie si luego editas la estrategia. */
  stepsTotal: number;

  session: MarketSession;
  tags: string[];
  /** Nota de 1 a 5 sobre lo bien que se ejecuto el plan. */
  execution: number | null;
  notes: string;
  images: string[];

  createdAt: string;
  updatedAt: string;
}

export type BacktestStatus = 'en-curso' | 'completada' | 'archivada';

export interface Backtest {
  id: string;
  name: string;
  strategy: string;
  instrument: string;
  timeframe: string;
  periodFrom: string | null;
  periodTo: string | null;
  startingBalance: number;
  currency: Currency;
  /** Riesgo por operacion en % del balance, solo informativo. */
  riskPerTrade: number | null;
  status: BacktestStatus;
  hypothesis: string;
  conclusion: string;
  createdAt: string;
  updatedAt: string;
}

/* ---------------------------- Journals ---------------------------- */

export type BlockType = 'heading' | 'text' | 'image' | 'checklist' | 'quote' | 'trade' | 'divider';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Block {
  id: string;
  type: BlockType;
  /** heading, text y quote guardan aqui su contenido. */
  text?: string;
  /** image: url media:// + pie de foto. */
  src?: string;
  caption?: string;
  /** checklist */
  items?: ChecklistItem[];
  /** trade: id de la operacion enlazada. */
  tradeId?: string;
}

export interface Journal {
  id: string;
  title: string;
  /** Dia al que se refiere la entrada: 2026-09-20 */
  date: string;
  accountId: string | null;
  /** Estado de animo / control emocional de 1 a 5. */
  mood: number | null;
  tags: string[];
  blocks: Block[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Settings {
  locale: string;
  activeAccountId: string | null;
}

export interface Database {
  version: number;
  accounts: Account[];
  strategies: Strategy[];
  trades: Trade[];
  backtests: Backtest[];
  journals: Journal[];
  settings: Settings;
}

/* --------------------- Puente expuesto por Electron --------------------- */

export interface ConfirmOptions {
  title?: string;
  message?: string;
  detail?: string;
  confirmLabel?: string;
}

export interface AppInfo {
  dataDir: string;
  dataFile: string;
  version: string;
  electron: string;
}

export interface ElectronApi {
  loadDb(): Promise<Database>;
  saveDb(db: Database): Promise<boolean>;
  saveMedia(bytes: Uint8Array, mime: string | null, name: string | null): Promise<string>;
  pickImages(): Promise<string[]>;
  deleteMedia(url: string): Promise<boolean>;
  exportBackup(db: Database): Promise<string | null>;
  importBackup(): Promise<Database | null>;
  appInfo(): Promise<AppInfo>;
  openDataDir(): Promise<void>;
  confirm(opts: ConfirmOptions): Promise<boolean>;
}

declare global {
  interface Window {
    api: ElectronApi;
  }
}
