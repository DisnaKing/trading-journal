/**
 * Cola de guardado de la interfaz, sin dependencias de React ni de Electron
 * para poder probarla. Garantiza que:
 *  - normalmente no hay dos guardados a la vez;
 *  - si falla, el estado se conserva y se reintenta solo;
 *  - un guardado viejo que falla nunca pisa a uno más nuevo (cada estado lleva un número);
 *  - al recargar, lo pendiente sale en el acto aunque haya otro guardado en curso
 *    (la cola del proceso principal mantiene el orden).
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
  /** Guarda ya lo pendiente y espera a todo. Devuelve true si no queda nada sin guardar. */
  flush(): Promise<boolean>;
  /** Envía ya lo pendiente sin esperar a un guardado en curso (para beforeunload). */
  sendNow(): void;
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
  let seq = 0; // número del último estado programado
  let latestSeq = 0;
  let sentSeq = 0; // número del último estado enviado
  let inFlight: Promise<boolean> | null = null;
  const attempts = new Set<Promise<boolean>>();
  let timer: unknown = null;
  let state: SaverState = { error: null, savedAt: null, warnings: [] };

  const emit = (patch: Partial<SaverState>) => {
    state = { ...state, ...patch };
    options.onChange(state);
  };

  const clear = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const arm = (ms: number) => {
    clear();
    timer = setTimer(() => {
      timer = null;
      void run();
    }, ms);
  };

  /** Envía un estado. Si falla y sigue siendo el más nuevo, vuelve a quedar pendiente. */
  function attempt(snapshot: T, n: number): Promise<boolean> {
    sentSeq = n;
    const p = (async () => {
      let outcome: SaveOutcome;
      try {
        outcome = await options.save(snapshot);
      } catch (err) {
        outcome = { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
      if (outcome.ok) {
        emit({ error: null, savedAt: now(), warnings: outcome.warnings ?? [] });
        return true;
      }
      // Un fallo de un estado ya superado no cuenta: lo que vale es lo más nuevo.
      if (n === sentSeq && !hasLatest) {
        latest = snapshot;
        latestSeq = n;
        hasLatest = true;
        emit({ error: outcome.error });
        arm(retryMs);
      } else if (n >= latestSeq && n === sentSeq) {
        emit({ error: outcome.error });
      }
      return false;
    })();
    attempts.add(p);
    void p.finally(() => attempts.delete(p));
    return p;
  }

  function take(): { value: T; n: number } {
    const value = latest as T;
    hasLatest = false;
    latest = undefined;
    return { value, n: latestSeq };
  }

  function run(): Promise<boolean> {
    // Si llega algo nuevo justo cuando termina el guardado en curso, se encadena otro.
    if (inFlight) return inFlight.then((ok) => (ok && hasLatest ? run() : ok));
    const current: Promise<boolean> = (async () => {
      while (hasLatest) {
        const { value, n } = take();
        if (!(await attempt(value, n))) return false;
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
      latestSeq = ++seq;
      hasLatest = true;
      arm(debounceMs);
    },
    async flush() {
      clear();
      await run();
      await Promise.all([...attempts]);
      return !hasLatest && state.error === null;
    },
    sendNow() {
      if (!hasLatest) return;
      clear();
      const { value, n } = take();
      void attempt(value, n);
    },
    hasPending: () => hasLatest || inFlight !== null || attempts.size > 0,
  };
}
