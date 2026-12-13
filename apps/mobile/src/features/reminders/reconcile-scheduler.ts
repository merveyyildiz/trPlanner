// Serialises and debounces reconcile runs (same mutex + rerun pattern as the sync provider): bursts
// of data changes collapse into one run, and a request that arrives mid-run triggers exactly one more.

export interface Reconciler {
  /** Debounced: runs after `debounceMs` of quiet. */
  request(): void;
  /** Runs as soon as no run is active; resolves when the run that covers this request is done. */
  runNow(): Promise<void>;
  dispose(): void;
  /**
   * `dispose()` and wait for the run in flight. A run checks `isActive` before every OS write, so
   * once this resolves nothing more will be scheduled (logout calls it before `cancelAll`).
   */
  stopAndDrain(): Promise<void>;
}

export function createReconciler(
  run: (isActive: () => boolean) => Promise<void>,
  debounceMs: number,
): Reconciler {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let rerun = false;
  let disposed = false;
  const isActive = (): boolean => !disposed;

  const clear = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const runNow = (): Promise<void> => {
    clear();
    if (disposed) return Promise.resolve();
    if (running !== null) {
      rerun = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          rerun = false;
          try {
            await run(isActive);
          } catch {
            // One failed run must not stop later ones; the next trigger retries.
          }
        } while (rerun && !disposed);
      } finally {
        running = null;
      }
    })();
    return running;
  };

  const dispose = (): void => {
    disposed = true;
    clear();
  };

  return {
    request() {
      if (disposed) return;
      clear();
      timer = setTimeout(() => {
        timer = null;
        void runNow();
      }, debounceMs);
    },
    runNow,
    dispose,
    async stopAndDrain() {
      dispose();
      if (running !== null) await running;
    },
  };
}
