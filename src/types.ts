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

/** Cómo se mide la pérdida máxima de una cuenta de fondeo. */
export type DrawdownMode = 'static' | 'trailing';

export interface Account {
  id: string;
  name: string;
  broker: string;
  currency: Currency;
  initialBalance: number;
  kind: AccountKind;
  color: string;
  /**
   * Estrategia por defecto al registrar una operación en esta cuenta.
   * Cada operación puede elegir otra: una cuenta puede operar varias.
   */
  strategyId: string | null;
  /** Solo informativo, para cuentas de fondeo. */
  profitTarget?: number | null;
  maxDrawdown?: number | null;
  /** Pérdida máxima en un día, en dinero. */
  dailyLossLimit?: number | null;
  /** Estática: desde el capital inicial. Trailing: desde el máximo de equity. */
  drawdownMode?: DrawdownMode | null;
  /** Días mínimos con al menos una operación cerrada. */
  minDays?: number | null;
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
  /**
   * true si el resultado lo escribió el usuario (o venía del broker) y no
   * debe recalcularse al cambiar el multiplicador del instrumento.
   */
  pnlManual?: boolean;
  /** true si el riesgo lo escribió el usuario y no debe recalcularse desde el stop. */
  riskManual?: boolean;
  /** Huella de una importación CSV, para no duplicar la misma operación. */
  importKey?: string | null;

  /** Nombre de la estrategia. Se guarda siempre, aunque no venga de una definida. */
  strategy: string;
  /** Estrategia definida en la sección Estrategias, si la operación viene de una. */
  strategyId: string | null;
  /** Ids de los pasos del plan que se marcaron al guardar la operación. */
  stepsFollowed: string[];
  /** Cuántos pasos tenía el plan en ese momento, para que el % no cambie si luego editas la estrategia. */
  stepsTotal: number;

  session: MarketSession;
  /** Etiquetas del setup (ruptura, FVG…). Distintas de los errores. */
  tags: string[];
  /** Errores de ejecución o de psicología, separados de las etiquetas del setup. */
  mistakeTags: string[];
  emotionBefore: string | null;
  emotionAfter: string | null;
  /** Precio más adverso alcanzado durante la operación (MAE), anotado a mano. */
  maePrice: number | null;
  /** Precio más favorable alcanzado durante la operación (MFE), anotado a mano. */
  mfePrice: number | null;
  /** Nota de 1 a 5 sobre lo bien que se ejecuto el plan. */
  execution: number | null;
  notes: string;
  images: string[];

  createdAt: string;
  updatedAt: string;
}

/** Setup visto y no tomado. No entra en el resultado de la cuenta. */
export type MissedOutcome = 'objetivo' | 'stop' | 'sin-definir' | 'otro';

export interface MissedTrade {
  id: string;
  accountId: string | null;
  symbol: string;
  direction: Direction;
  /** Momento en que se vio el setup: 2026-09-20T14:30 */
  seenAt: string;
  strategy: string;
  strategyId: string | null;
  session: MarketSession;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** Qué habría pasado si se hubiera tomado, según el gráfico. */
  outcome: MissedOutcome;
  /** R hipotética si se conoce; si no, se estima con objetivo/stop. */
  hypotheticalR: number | null;
  reason: string;
  notes: string;
  tags: string[];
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
  /** Checklist previa a la sesión, ligada al día de esta entrada. */
  preSession: ChecklistItem[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Settings {
  locale: string;
  activeAccountId: string | null;
  /** Plantilla de la checklist previa a la sesión. */
  preSessionTemplate: ChecklistItem[];
  /** Escala de la interfaz, de 100 a 150. Ausente en copias antiguas: 100. */
  fontScale?: number;
  reduceMotion?: boolean;
  highContrast?: boolean;
  /** Resultados en azul y naranja; los signos + y − se mantienen. */
  colorBlind?: boolean;
}

/** Cómo se convierte un movimiento de precio en dinero. */
export type InstrumentKind = 'future' | 'forex' | 'metal' | 'other';
export type PnlMode = 'fixed' | 'divide-by-price';

/**
 * Ficha editable de un instrumento. `pointValue` es el dinero que vale un
 * movimiento de 1.0 en el precio, por 1 unidad de cantidad (1 contrato o 1 lote).
 * NQ: 20. EURUSD con lotes: 100000. USDJPY: 100000 y se divide por el precio.
 */
export interface Instrument {
  id: string;
  symbol: string;
  name: string;
  kind: InstrumentKind;
  tickSize: number;
  pointValue: number;
  pnlMode: PnlMode;
  /** Etiqueta de la cantidad: contratos, lotes… */
  quantityUnit: string;
  aliases: string[];
}

/** Campos internos a los que se puede asignar una columna del CSV. */
export type CsvField =
  | 'symbol'
  | 'side'
  | 'quantity'
  | 'price'
  | 'fillPrice'
  | 'entryPrice'
  | 'exitPrice'
  | 'status'
  | 'commission'
  | 'time'
  | 'closeTime'
  | 'orderId'
  | 'pnl'
  | 'stopLoss'
  | 'takeProfit';

export type CsvImportMode = 'executions' | 'trades';

/** Mapeo de columnas guardado por el usuario. */
export interface CsvMapping {
  id: string;
  name: string;
  /** Nombre de columna del CSV para cada campo interno. Vacío = no mapeado. */
  columns: Partial<Record<CsvField, string>>;
  mode: CsvImportMode;
  /** Si está definido, solo se importan filas cuyo estado coincida (sin distinguir mayúsculas). */
  filledStatus: string | null;
  delimiter: ',' | ';' | '\t' | 'auto';
  createdAt: string;
  updatedAt: string;
}

export const DB_VERSION = 3;

export const DEFAULT_EMOTIONS = [
  'Calma',
  'Confianza',
  'Neutral',
  'Ansiedad',
  'FOMO',
  'Miedo',
  'Euforia',
  'Frustración',
  'Aburrimiento',
] as const;

export const DEFAULT_MISTAKE_TAGS = [
  'FOMO',
  'Revancha',
  'Sobreoperar',
  'Stop movido',
  'Fuera de plan',
  'Salida temprana',
  'Tamaño excesivo',
  'Sin stop',
] as const;

export function defaultPreSessionTemplate(): ChecklistItem[] {
  return [
    { id: 'pre_news', text: 'He revisado el calendario económico', done: false },
    { id: 'pre_levels', text: 'He marcado los niveles del día', done: false },
    { id: 'pre_risk', text: 'He definido el riesgo máximo de la jornada', done: false },
    { id: 'pre_mood', text: 'He anotado cómo me siento antes de operar', done: false },
    { id: 'pre_ready', text: 'Plataforma y gráficos listos', done: false },
  ];
}

export interface Database {
  version: number;
  accounts: Account[];
  strategies: Strategy[];
  trades: Trade[];
  missedTrades: MissedTrade[];
  backtests: Backtest[];
  journals: Journal[];
  instruments: Instrument[];
  csvMappings: CsvMapping[];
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

export type UpdateStatusKind =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'uptodate'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

export interface UpdateStatus {
  enabled: boolean;
  status: UpdateStatusKind;
  currentVersion: string;
  availableVersion: string | null;
  percent: number;
  error: string | null;
  message: string;
}

export type UpdateInstallResult = { ok: true } | Failure;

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
  getUpdateStatus(): Promise<UpdateStatus>;
  checkForUpdates(): Promise<UpdateStatus>;
  installUpdate(): Promise<UpdateInstallResult>;
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void;
}

declare global {
  interface Window {
    api: ElectronApi;
  }
}
