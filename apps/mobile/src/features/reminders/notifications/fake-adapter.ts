import type {
  ExactAlarmState,
  NotificationAdapter,
  NotificationTap,
  PermissionState,
  ScheduleRequest,
  ScheduledEntry,
} from './notifications-adapter.types';

// An in-memory OS for tests: a pending list keyed by identifier (schedule replaces, like the real
// one) plus a call log, so tests can assert "second reconcile = zero OS writes".

export type FakeCall =
  | { type: 'initialize' }
  | { type: 'schedule'; key: string; fireAt: string; title: string; body: string }
  | { type: 'cancel'; key: string }
  | { type: 'cancelAll' };

export interface FakeAdapter extends NotificationAdapter {
  calls: FakeCall[];
  pending: Map<string, ScheduleRequest>;
  permission: PermissionState;
  exactAlarm: ExactAlarmState;
  lastTap: NotificationTap | null;
  /** Schedule/cancel/cancelAll calls only (reads and initialize excluded). */
  writes(): FakeCall[];
  /** Simulates the OS dropping a pending notification (revoked exact alarm, reinstall, ...). */
  dropPending(key: string): void;
  emitTap(tap: NotificationTap): void;
}

export function createFakeAdapter(
  options: { permission?: PermissionState; exactAlarm?: ExactAlarmState; supported?: boolean } = {},
): FakeAdapter {
  const listeners = new Set<(tap: NotificationTap) => void>();
  const fake: FakeAdapter = {
    isSupported: options.supported ?? true,
    calls: [],
    pending: new Map(),
    permission: options.permission ?? 'granted',
    exactAlarm: options.exactAlarm ?? 'granted',
    lastTap: null,
    writes: () => fake.calls.filter((call) => call.type !== 'initialize'),
    dropPending: (key) => {
      fake.pending.delete(key);
    },
    emitTap: (tap) => {
      for (const listener of [...listeners]) listener(tap);
    },
    initialize: async () => {
      fake.calls.push({ type: 'initialize' });
    },
    getPermissionState: async () => fake.permission,
    requestPermission: async () => {
      if (fake.permission === 'undetermined') fake.permission = 'granted';
      return fake.permission;
    },
    getExactAlarmState: async () => fake.exactAlarm,
    requestExactAlarmPermission: async () => {},
    listScheduled: async (): Promise<ScheduledEntry[]> =>
      [...fake.pending.values()].map((request) => ({
        identifier: request.key,
        data: request.data,
      })),
    schedule: async (request) => {
      fake.calls.push({
        type: 'schedule',
        key: request.key,
        fireAt: request.fireAt,
        title: request.title,
        body: request.body,
      });
      fake.pending.set(request.key, request);
    },
    cancel: async (key) => {
      fake.calls.push({ type: 'cancel', key });
      fake.pending.delete(key);
    },
    cancelAll: async () => {
      fake.calls.push({ type: 'cancelAll' });
      fake.pending.clear();
    },
    scheduleTest: async () => {},
    addTapListener: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getLastTap: () => fake.lastTap,
    clearLastTap: () => {
      fake.lastTap = null;
    },
  };
  return fake;
}
