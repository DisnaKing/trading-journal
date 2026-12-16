/**
 * Cola de guardado de la interfaz, sin dependencias de React ni de Electron
 * para poder probarla. Garantiza que:
 *  - nunca hay dos guardados a la vez;
 *  - si falla, el estado se conserva y se reintenta solo;
 *  - un guardado viejo que falla nunca pisa a uno más nuevo.
 */

export type SaveOutcome = { ok: true; warnings?: string[] } | { ok: false; error: string };

export interface SaverState {
  /** Mensaje del último fallo; null si el último guardado fue bien. */
  error: string | null;
  savedAt: number | null;
  warnings: string[];
}

export interface SaverOptions<T> {
  save: (value: T) => Promise<SaveOutcome>;
  onChange: (state: SaverState) => void;
  debounceMs?: number;
  retryMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface Saver<T> {
  schedule(value: T): void;
  /** Guarda ya lo pendiente. Devuelve true si no queda nada sin guardar. */
  flush(): Promise<boolean>;
  hasPending(): boolean;
}

export function createSaver<T>(options: SaverOptions<T>): Saver<T> {
  const debounceMs = options.debounceMs ?? 400;
  const retryMs = options.retryMs ?? 5000;
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));

  let latest: T | undefined;
  let hasLatest = false;
  let inFlight: Promise<boolean> | null = null;
  let timer: unknown = null;
  let state: SaverState = { error: null, savedAt: null, warnings: [] };

  const emit = (patch: Partial<SaverState>) => {
    state = { ...state, ...patch };
    options.onChange(state);
  };

  const arm = (ms: number) => {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      void run();
    }, ms);
  };

  function run(): Promise<boolean> {
    // Si llega algo nuevo justo cuando termina el guardado en curso, se encadena otro.
    if (inFlight) return inFlight.then((ok) => (ok && hasLatest ? run() : ok));
    const current: Promise<boolean> = (async () => {
      while (hasLatest) {
        const snapshot = latest as T;
        hasLatest = false;
        latest = undefined;
        let outcome: SaveOutcome;
        try {
          outcome = await options.save(snapshot);
        } catch (err) {
          outcome = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
        if (!outcome.ok) {
          // Si mientras tanto llegó un estado más nuevo, ese es el que vale: el viejo se descarta.
          if (!hasLatest) {
            latest = snapshot;
            hasLatest = true;
          }
          emit({ error: outcome.error });
          arm(retryMs);
          return false;
        }
        emit({ error: null, savedAt: now(), warnings: outcome.warnings ?? [] });
      }
      return true;
    })();
    inFlight = current;
    void current.finally(() => {
      if (inFlight === current) inFlight = null;
    });
    return current;
  }

  return {
    schedule(value) {
      latest = value;
      hasLatest = true;
      arm(debounceMs);
    },
    flush() {
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
      return run();
    },
    hasPending: () => hasLatest || inFlight !== null,
  };
}
