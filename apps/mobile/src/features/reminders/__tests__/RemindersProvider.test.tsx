import { StrictMode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { createWorld, type World } from '@/test-utils/reminder-fixtures';

import { createFakeAdapter, type FakeAdapter } from '../notifications/fake-adapter';
import { createReminder } from '../operations';
import {
  RemindersProvider,
  useReminderPlatform,
  type RemindersContextValue,
} from '../RemindersProvider';

let mockDb: SQLiteDatabase;
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
// The tap hook needs the router and auth; it has its own test.
jest.mock('../use-notification-tap', () => ({ useNotificationTap: () => undefined }));
jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

// Item: 2026-05-02 10:00 Europe/Rome = 08:00Z; a 60 min reminder fires at 07:00Z.
const NOW = new Date('2026-05-01T00:00:00Z');
let w: World;
let fake: FakeAdapter;
let platform: RemindersContextValue | null;
let appStateHandlers: ((state: AppStateStatus) => void)[];

function Probe() {
  platform = useReminderPlatform();
  return null;
}

function mount(strict = false) {
  const tree = (
    <RemindersProvider adapter={fake}>
      <Probe />
    </RemindersProvider>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

const flush = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
  w = await createWorld();
  mockDb = w.db;
  fake = createFakeAdapter();
  platform = null;
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandlers.push(handler);
    return { remove: jest.fn() };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const target = () => ({ kind: 'item', itemId: w.itemId }) as const;

describe('RemindersProvider triggers', () => {
  it('schedules after a local write once the 750 ms debounce has passed', async () => {
    mount();
    await flush();
    expect(fake.writes()).toEqual([]);

    await createReminder(w.db, { target: target(), offsetMinutes: 60 });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(749);
    });
    expect(fake.writes()).toEqual([]);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    await waitFor(() => expect(fake.pending.size).toBe(1));
  });

  it('reconciles when the app returns to the foreground', async () => {
    await createReminder(w.db, { target: target(), offsetMinutes: 60 });
    mount();
    await waitFor(() => expect(fake.pending.size).toBe(1));

    for (const key of [...fake.pending.keys()]) fake.dropPending(key);
    expect(fake.pending.size).toBe(0);
    await act(async () => {
      for (const handler of appStateHandlers) handler('background');
    });
    await flush();
    expect(fake.pending.size).toBe(0);
    await act(async () => {
      for (const handler of appStateHandlers) handler('active');
    });
    await waitFor(() => expect(fake.pending.size).toBe(1));
  });

  it('reconciles right after the permission is granted', async () => {
    fake.permission = 'undetermined';
    await createReminder(w.db, { target: target(), offsetMinutes: 60 });
    mount();
    await flush();
    await waitFor(() => expect(platform?.permission).toBe('undetermined'));
    expect(fake.pending.size).toBe(0);

    await act(async () => {
      await platform?.requestPermission();
    });
    await waitFor(() => expect(fake.pending.size).toBe(1));
    expect(platform?.permission).toBe('granted');
  });
});

describe('RemindersProvider effect lifecycle', () => {
  it('keeps working when the effect re-runs (StrictMode mount, unmount, mount)', async () => {
    await createReminder(w.db, { target: target(), offsetMinutes: 60 });
    mount(true);
    await waitFor(() => expect(fake.pending.size).toBe(1));

    await createReminder(w.db, { target: target(), offsetMinutes: 120 });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(750);
    });
    await waitFor(() => expect(fake.pending.size).toBe(2));
  });

  it('a remount after unmount reconciles again with a fresh reconciler', async () => {
    await createReminder(w.db, { target: target(), offsetMinutes: 60 });
    const first = mount();
    await waitFor(() => expect(fake.pending.size).toBe(1));
    first.unmount();

    for (const key of [...fake.pending.keys()]) fake.dropPending(key);
    mount();
    await waitFor(() => expect(fake.pending.size).toBe(1));
  });
});
