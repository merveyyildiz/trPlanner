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
import { AppState, Linking } from 'react-native';

import { subscribeToDataChanges } from '@/features/data/data-events';
import { useDb } from '@/features/data/DatabaseProvider';
import { getMeta, setMeta } from '@/features/trips/sync-meta-repository';

import { notificationAdapter } from './notifications/notifications-adapter';
import type {
  ExactAlarmState,
  NotificationAdapter,
  PermissionState,
} from './notifications/notifications-adapter.types';
import { META_EXACT_HINT_DISMISSED, reconcile, type ReconcileResult } from './reconcile';
import { createReconciler, type Reconciler } from './reconcile-scheduler';
import { registerReminderStopper } from './reminder-lifecycle';
import { useNotificationTap } from './use-notification-tap';

const RECONCILE_DEBOUNCE_MS = 750;
const META_PRE_PROMPT_SEEN = 'rem_pre_prompt_seen';

export type RemindersContextValue = {
  isSupported: boolean;
  /** `unsupported` on web. Re-read on every foreground, so returning from Settings updates it. */
  permission: PermissionState;
  /** Android 12+ only; `not_applicable` elsewhere. */
  exactAlarm: ExactAlarmState;
  deviceTimeZone: string;
  /** The last reconcile, for the dev debug screen (desired set, skipped reasons). */
  lastResult: ReconcileResult | null;
  /** Device-local flags, never synced. */
  prePromptSeen: boolean;
  exactHintDismissed: boolean;
  markPrePromptSeen: () => Promise<void>;
  dismissExactHint: () => Promise<void>;
  /** The OS permission prompt (the in-app pre-prompt is the caller's job). */
  requestPermission: () => Promise<PermissionState>;
  openSettings: () => void;
  requestExactAlarm: () => Promise<void>;
  /** Runs a reconcile now (debug button); resolves when it is done. */
  reconcileNow: () => Promise<void>;
  scheduleTestNotification: (inSeconds: number) => Promise<void>;
};

export const RemindersContext = createContext<RemindersContextValue | null>(null);

function currentTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function NotificationTapHandler({ adapter }: { adapter: NotificationAdapter }) {
  useNotificationTap(adapter);
  return null;
}

/**
 * Keeps the OS notifications in step with the reminders (ADR 0020). Mounted under the database and
 * sync providers in `app/(app)/_layout.tsx`. The adapter is injectable for tests.
 */
export function RemindersProvider({
  children,
  adapter = notificationAdapter,
}: {
  children: ReactNode;
  adapter?: NotificationAdapter;
}) {
  const db = useDb();
  const [permission, setPermission] = useState<PermissionState>(
    adapter.isSupported ? 'undetermined' : 'unsupported',
  );
  const [exactAlarm, setExactAlarm] = useState<ExactAlarmState>('not_applicable');
  const [deviceTimeZone, setDeviceTimeZone] = useState(currentTimeZone);
  const [lastResult, setLastResult] = useState<ReconcileResult | null>(null);
  const [prePromptSeen, setPrePromptSeen] = useState(false);
  const [exactHintDismissed, setExactHintDismissed] = useState(false);
  const mountedRef = useRef(true);

  const readFlags = useCallback(async (): Promise<void> => {
    const [seen, dismissed] = await Promise.all([
      getMeta(db, META_PRE_PROMPT_SEEN),
      getMeta(db, META_EXACT_HINT_DISMISSED),
    ]);
    if (mountedRef.current) {
      setPrePromptSeen(seen === '1');
      setExactHintDismissed(dismissed === '1');
    }
  }, [db]);

  // Created inside the effect: a disposed reconciler never runs again, so a ref created during render
  // would stay dead after an effect re-run (StrictMode double effects, Fast Refresh).
  const reconcilerRef = useRef<Reconciler | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const reconciler = createReconciler(async (isActive) => {
      const result = await reconcile(db, adapter, new Date(), isActive);
      if (mountedRef.current) {
        setLastResult(result);
        setPermission(result.permission);
        setExactAlarm(result.exactAlarm);
      }
      await readFlags();
    }, RECONCILE_DEBOUNCE_MS);
    reconcilerRef.current = reconciler;
    const unregister = registerReminderStopper(() => reconciler.stopAndDrain());
    void readFlags();
    void reconciler.runNow();
    // Local writes and sync results both arrive here, so edits to a reminder or to its event
    // (time, title, day, delete) reschedule after the debounce.
    const off = subscribeToDataChanges(() => reconciler.request());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // The OS keeps its own clock zone; only what we display depends on it.
      setDeviceTimeZone(currentTimeZone());
      void reconciler.runNow();
    });
    return () => {
      mountedRef.current = false;
      off();
      subscription.remove();
      unregister();
      reconciler.dispose();
      reconcilerRef.current = null;
    };
  }, [db, adapter, readFlags]);

  const requestPermission = useCallback(async (): Promise<PermissionState> => {
    const state = await adapter.requestPermission();
    setPermission(state);
    void reconcilerRef.current?.runNow();
    return state;
  }, [adapter]);

  const value = useMemo<RemindersContextValue>(
    () => ({
      isSupported: adapter.isSupported,
      permission,
      exactAlarm,
      deviceTimeZone,
      lastResult,
      prePromptSeen,
      exactHintDismissed,
      markPrePromptSeen: async () => {
        await setMeta(db, META_PRE_PROMPT_SEEN, '1');
        setPrePromptSeen(true);
      },
      dismissExactHint: async () => {
        await setMeta(db, META_EXACT_HINT_DISMISSED, '1');
        setExactHintDismissed(true);
      },
      requestPermission,
      openSettings: () => void Linking.openSettings(),
      requestExactAlarm: () => adapter.requestExactAlarmPermission(),
      reconcileNow: () => reconcilerRef.current?.runNow() ?? Promise.resolve(),
      scheduleTestNotification: (inSeconds) => adapter.scheduleTest(inSeconds),
    }),
    [
      adapter,
      db,
      permission,
      exactAlarm,
      deviceTimeZone,
      lastResult,
      prePromptSeen,
      exactHintDismissed,
      requestPermission,
    ],
  );

  return (
    <RemindersContext.Provider value={value}>
      {children}
      <NotificationTapHandler adapter={adapter} />
    </RemindersContext.Provider>
  );
}

export function useReminderPlatform(): RemindersContextValue {
  const context = useContext(RemindersContext);
  if (context === null) {
    throw new Error('useReminderPlatform must be used inside RemindersProvider');
  }
  return context;
}

/** Permission state for the UI (banners, BellOff): undetermined | granted | denied | unsupported. */
export function useNotificationPermission(): PermissionState {
  return useReminderPlatform().permission;
}
