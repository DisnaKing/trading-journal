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
  let failures = 0; // cuántos fallos "vigentes" ha habido (para que flush no dé vueltas sin fin)
  let lastFailed = false;
  const attempts = new Set<Promise<void>>();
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
      pump();
    }, ms);
  };

  function take(): { value: T; n: number } {
    const value = latest as T;
    hasLatest = false;
    latest = undefined;
    return { value, n: latestSeq };
  }

  /** Envía lo pendiente si no hay ya un envío en curso. */
  function pump() {
    if (attempts.size > 0 || !hasLatest) return;
    const { value, n } = take();
    attempt(value, n);
  }

  /**
   * Regla: si queda algo sin guardar, hay un envío en curso o un temporizador armado.
   * Se revisa cada vez que acaba un envío.
   */
  function afterAttempt() {
    if (attempts.size > 0 || !hasLatest || timer !== null) return;
    if (lastFailed) arm(retryMs);
    else pump();
  }

  /** Envía un estado. Si falla y sigue siendo el último enviado, vuelve a quedar pendiente. */
  function attempt(snapshot: T, n: number) {
    sentSeq = n;
    const p: Promise<void> = (async () => {
      let outcome: SaveOutcome;
      try {
        outcome = await options.save(snapshot);
      } catch (err) {
        outcome = { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
      // Lo que cuenta es el envío más nuevo: el resultado de uno ya superado se ignora.
      const current = n === sentSeq;
      if (outcome.ok) {
        if (current) {
          lastFailed = false;
          emit({ error: hasLatest ? state.error : null, savedAt: now(), warnings: outcome.warnings ?? [] });
        } else {
          emit({ savedAt: now() });
        }
      } else if (current) {
        if (!hasLatest) {
          latest = snapshot;
          latestSeq = n;
          hasLatest = true;
        }
        lastFailed = true;
        failures++;
        emit({ error: outcome.error });
      }
    })();
    attempts.add(p);
    void p.finally(() => {
      attempts.delete(p);
      afterAttempt();
    });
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
      for (;;) {
        const before = failures;
        if (attempts.size > 0) await Promise.all([...attempts]);
        else if (hasLatest) {
          const { value, n } = take();
          attempt(value, n);
        } else break;
        if (failures !== before) break; // falló: se queda pendiente y el temporizador reintenta
      }
      if (hasLatest && attempts.size === 0 && timer === null) arm(retryMs);
      return !hasLatest && attempts.size === 0 && state.error === null;
    },
    sendNow() {
      if (!hasLatest) return;
      clear();
      const { value, n } = take();
      attempt(value, n);
    },
    hasPending: () => hasLatest || attempts.size > 0,
  };
}
