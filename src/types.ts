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

/** Los fallos esperados vuelven como texto en español, no como excepción. */
export type Failure = { ok: false; error: string };

/** Aviso de arranque: datos dañados o ausentes. `backup` es la copia buena que conviene importar (estable). */
export interface RecoveryNotice {
  kind: 'corrupt' | 'missing';
  /** El data.json dañado, apartado en backups/. */
  damagedFile: string | null;
  backup: string | null;
  /** true: data.json sigue sin poder leerse y la aplicación ha arrancado vacía; false: ya carga bien. */
  stillDamaged: boolean;
}

/** Si la lectura falla (o el fichero estaba corrupto) la interfaz lo tiene que enseñar. */
export type LoadResult =
  | { ok: true; db: Database; notice?: RecoveryNotice }
  | Failure;

export type SaveResult = { ok: true; warnings: string[] } | Failure;

/** Estado de la carpeta opcional para una segunda copia (solo en la aplicación de escritorio). */
export interface ExternalStatus {
  folder: string | null;
  /** La subcarpeta propia dentro de la elegida: lo único que se escribe. */
  copyDir: string | null;
  /** Fecha ISO de la última copia correcta. */
  lastOk: string | null;
  error: string | null;
  /** config.json ilegible: la segunda copia está parada hasta que se arregle. */
  configError: string | null;
  busy: boolean;
}

export type ExternalResult = { ok: true; canceled?: boolean; status?: ExternalStatus } | Failure;

export type ExportResult = { ok: true; canceled?: boolean; path?: string } | Failure;

export type ImportResult =
  | { ok: true; canceled: true }
  | { ok: true; canceled?: false; db: Database; warnings: string[] }
  | Failure;

export interface ElectronApi {
  loadDb(): Promise<LoadResult>;
  saveDb(db: Database): Promise<SaveResult>;
  saveMedia(bytes: Uint8Array, mime: string | null, name: string | null): Promise<string>;
  pickImages(): Promise<string[]>;
  deleteMedia(url: string): Promise<boolean>;
  exportBackup(db: Database): Promise<ExportResult>;
  /** Recibe el estado actual para guardarlo antes de sustituirlo. La confirmación la pide el proceso principal. */
  importBackup(currentDb: Database): Promise<ImportResult>;
  getExternal(): Promise<ExternalStatus>;
  chooseExternal(): Promise<ExternalResult>;
  clearExternal(): Promise<ExternalResult>;
  copyExternalNow(): Promise<ExternalResult>;
  onBackupStatus(callback: (status: ExternalStatus) => void): () => void;
  /** Aviso de la copia local de capturas (null cuando se arregla). */
  onBackupWarning(callback: (message: string | null) => void): () => void;
  /** Al cerrar la ventana, el proceso principal pide vaciar lo pendiente; devuelve si quedó todo guardado. */
  onFlushRequest(handler: () => Promise<boolean>): () => void;
  /** El aviso cambia (p. ej. al apartarse un rescate al guardar). */
  onNotice(callback: (notice: RecoveryNotice) => void): () => void;
  /** Descarta el aviso de recuperación (ya no se enseña al reabrir). */
  dismissNotice(): Promise<void>;
  appInfo(): Promise<AppInfo>;
  openDataDir(): Promise<void>;
  confirm(opts: ConfirmOptions): Promise<boolean>;
}

declare global {
  interface Window {
    api: ElectronApi;
  }
}
