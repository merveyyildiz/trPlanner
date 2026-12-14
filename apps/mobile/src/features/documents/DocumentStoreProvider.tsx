import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import { subscribeToDataChanges } from '@/features/data/data-events';

import { createExpoFileStore, type DocumentFileStore } from './file-store';
import { sweepDocuments } from './sweep';

const SWEEP_DEBOUNCE_MS = 800;

const StoreContext = createContext<DocumentFileStore | null>(null);

export function useDocumentStore(): DocumentFileStore {
  const store = useContext(StoreContext);
  if (store === null) {
    throw new Error('useDocumentStore must be used inside DocumentStoreProvider');
  }
  return store;
}

/**
 * Provides the file store and keeps files and rows in step: one sweep at startup, then one after
 * data changes settle (a delete here, or a pull that deleted an item). Never blocks rendering.
 */
export function DocumentStoreProvider({
  children,
  store: injected,
}: {
  children: ReactNode;
  store?: DocumentFileStore;
}) {
  // Not useDb(): DatabaseProvider renders this provider, and importing it back would be a cycle.
  const db = useSQLiteContext();
  const store = useMemo(() => injected ?? createExpoFileStore(), [injected]);

  useEffect(() => {
    // Web has no app-private file system; the Belgeler tab explains that.
    if (Platform.OS === 'web') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      // A failed sweep is retried by the next data change or the next start; nothing to surface.
      sweepDocuments(db, store).catch(() => undefined);
    };
    run();
    const unsubscribe = subscribeToDataChanges(() => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(run, SWEEP_DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
    };
  }, [db, store]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}
