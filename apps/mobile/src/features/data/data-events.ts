// Tiny pub/sub that tells live hooks to re-query and the sync provider to schedule a push.
// expo-sqlite's own change listener is native-only, and every write path here already knows
// when it has committed, so an explicit signal is simpler and works on web too.

type Listener = () => void;

const dataListeners = new Set<Listener>();
const localWriteListeners = new Set<Listener>();

function subscribe(set: Set<Listener>, listener: Listener): () => void {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

function emit(set: Set<Listener>): void {
  for (const listener of [...set]) {
    listener();
  }
}

/** Rows changed (local write or sync result): hooks should re-read. */
export const subscribeToDataChanges = (listener: Listener): (() => void) =>
  subscribe(dataListeners, listener);

/** The user changed data locally: the sync provider should debounce a push. */
export const subscribeToLocalWrites = (listener: Listener): (() => void) =>
  subscribe(localWriteListeners, listener);

export function emitDataChanged(): void {
  emit(dataListeners);
}

export function emitLocalWrite(): void {
  emit(dataListeners);
  emit(localWriteListeners);
}
