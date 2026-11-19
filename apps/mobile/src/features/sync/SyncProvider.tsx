import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import { apiClient } from '@/api/client';
import { subscribeToDataChanges, subscribeToLocalWrites } from '@/features/data/data-events';
import { useDb } from '@/features/data/DatabaseProvider';
import { getParkedConflictCount, getOutboxCount } from '@/features/trips/outbox-repository';
import { getLastSyncAt } from '@/features/trips/sync-meta-repository';
import type { ConflictEntry } from '@/features/trips/trip-types';

import { getAllConflicts } from './conflict-repository';
import { resolveConflict as applyResolution, type Resolution } from './conflict-resolver';
import { runSync } from './sync-engine';

export type SyncStatus = 'idle' | 'syncing' | 'error';

export type SyncContextValue = {
  syncStatus: SyncStatus;
  lastSyncAt: Date | null;
  // Every change not yet acknowledged by the server, conflicts included.
  pendingCount: number;
  // Records (not fields) waiting for the user's decision.
  conflictCount: number;
  conflicts: ConflictEntry[];
  errorMessage: string | null;
  triggerSync: () => void;
  notifyLocalWrite: () => void;
  refreshConflicts: () => Promise<void>;
  resolveConflict: (
    entity: string,
    entityId: string,
    resolutions: Record<string, Resolution>,
  ) => Promise<void>;
};

const SyncContext = createContext<SyncContextValue | null>(null);

const WRITE_DEBOUNCE_MS = 2_000;
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_CAP_MS = 5 * 60_000;

function backoffDelay(failures: number): number {
  const exponential = Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_CAP_MS);
  // Jitter keeps many devices from retrying in lockstep after an outage.
  return exponential + Math.random() * 1_000;
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [conflictCount, setConflictCount] = useState(0);
  const [conflicts, setConflicts] = useState<ConflictEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // A ref lock (not state) so two triggers in the same tick can never start two runs.
  const runningRef = useRef(false);
  const rerunRef = useRef(false);
  const failuresRef = useRef(0);
  const mountedRef = useRef(true);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshCounts = useCallback(async (): Promise<void> => {
    try {
      const [total, parked, entries] = await Promise.all([
        getOutboxCount(db),
        getParkedConflictCount(db),
        getAllConflicts(db),
      ]);
      if (mountedRef.current) {
        setPendingCount(total);
        setConflicts(entries);
        // Parked outbox entries (unexpected conflicts) count too, so nothing hides silently.
        const records = new Set(entries.map((c) => `${c.entity}:${c.entity_id}`));
        setConflictCount(records.size + parked);
      }
    } catch {
      // Counts are informational; a failed read must not break the UI.
    }
  }, [db]);

  const refreshConflicts = refreshCounts;

  const runRef = useRef<() => Promise<void>>(async () => {});

  const run = useCallback(async (): Promise<void> => {
    if (runningRef.current) {
      rerunRef.current = true;
      return;
    }
    runningRef.current = true;
    if (retryTimer.current !== null) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    setSyncStatus('syncing');
    let nextStatus: SyncStatus = 'idle';
    let nextMessage: string | null = null;
    try {
      do {
        rerunRef.current = false;
        const result = await runSync(db, apiClient);
        if (result.error !== null) {
          nextStatus = 'error';
          nextMessage =
            result.error.status === 0
              ? 'Bağlantı yok. Değişiklikler cihazda güvende, bağlantı gelince eşitlenecek.'
              : 'Eşitleme tamamlanamadı.';
          failuresRef.current += 1;
          // Only transient failures are retried; a refused session or a bad request is not.
          if (result.error.status === 0 || result.error.status >= 500) {
            retryTimer.current = setTimeout(
              () => void runRef.current(),
              backoffDelay(failuresRef.current),
            );
          }
          break;
        }
        failuresRef.current = 0;
        nextMessage =
          result.rejected.length > 0
            ? `${result.rejected.length} değişiklik sunucu tarafından kabul edilmedi.`
            : null;
        nextStatus = nextMessage === null ? 'idle' : 'error';
        if (mountedRef.current) {
          setLastSyncAt(new Date());
        }
      } while (rerunRef.current);
    } catch {
      nextStatus = 'error';
      nextMessage = 'Eşitleme sırasında beklenmeyen bir hata oluştu.';
    } finally {
      runningRef.current = false;
    }
    if (mountedRef.current) {
      setSyncStatus(nextStatus);
      setErrorMessage(nextMessage);
    }
    await refreshCounts();
  }, [db, refreshCounts]);

  useEffect(() => {
    runRef.current = run;
  }, [run]);

  const triggerSync = useCallback((): void => {
    void run();
  }, [run]);

  const resolveConflict = useCallback(
    async (
      entity: string,
      entityId: string,
      resolutions: Record<string, Resolution>,
    ): Promise<void> => {
      await applyResolution(db, entity, entityId, resolutions);
      await refreshConflicts();
      triggerSync();
    },
    [db, refreshConflicts, triggerSync],
  );

  const notifyLocalWrite = useCallback((): void => {
    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
    }
    debounceTimer.current = setTimeout(() => {
      debounceTimer.current = null;
      void run();
    }, WRITE_DEBOUNCE_MS);
  }, [run]);

  useEffect(() => {
    mountedRef.current = true;
    void getLastSyncAt(db).then((iso) => {
      if (iso !== null && mountedRef.current) {
        setLastSyncAt(new Date(iso));
      }
    });
    void refreshCounts();
    triggerSync();
    return () => {
      mountedRef.current = false;
      if (debounceTimer.current !== null) {
        clearTimeout(debounceTimer.current);
      }
      if (retryTimer.current !== null) {
        clearTimeout(retryTimer.current);
      }
    };
  }, [db, refreshCounts, triggerSync]);

  useEffect(() => {
    const offData = subscribeToDataChanges(() => void refreshCounts());
    const offWrites = subscribeToLocalWrites(notifyLocalWrite);
    return () => {
      offData();
      offWrites();
    };
  }, [refreshCounts, notifyLocalWrite]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        triggerSync();
      }
    });
    return () => subscription.remove();
  }, [triggerSync]);

  useEffect(() => {
    let wasOnline: boolean | null = null;
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      // Only the offline -> online edge triggers a sync; the first event just records state.
      if (online && wasOnline === false) {
        triggerSync();
      }
      wasOnline = online;
    });
    return unsubscribe;
  }, [triggerSync]);

  const value = useMemo<SyncContextValue>(
    () => ({
      syncStatus,
      lastSyncAt,
      pendingCount,
      conflictCount,
      conflicts,
      errorMessage,
      triggerSync,
      notifyLocalWrite,
      refreshConflicts,
      resolveConflict,
    }),
    [
      syncStatus,
      lastSyncAt,
      pendingCount,
      conflictCount,
      conflicts,
      errorMessage,
      triggerSync,
      notifyLocalWrite,
      refreshConflicts,
      resolveConflict,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const context = useContext(SyncContext);
  if (context === null) {
    throw new Error('useSync must be used inside SyncProvider');
  }
  return context;
}
