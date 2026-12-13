import { updateItem } from '@/features/itinerary/operations';
import { updateStay } from '@/features/stays/operations';
import { createWorld, type World } from '@/test-utils/reminder-fixtures';

import { createFakeAdapter, type FakeAdapter } from '../notifications/fake-adapter';
import { cancelAllReminderNotifications } from '../notifications/cancel-all';
import { noopAdapter } from '../notifications/noop-adapter';
import { createReminder, deleteReminder } from '../operations';
import { META_EXACT_HINT_DISMISSED, META_EXACT_STATE, reconcile } from '../reconcile';
import { createReconciler } from '../reconcile-scheduler';
import { registerReminderStopper, stopRemindersAndCancelAll } from '../reminder-lifecycle';
import { getScheduledNotifications } from '../scheduled-repository';
import { getMeta, setMeta } from '@/features/trips/sync-meta-repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

// Item: 2026-05-02 10:00 Europe/Rome = 08:00Z.
const NOW = new Date('2026-05-01T00:00:00Z');
let w: World;
let fake: FakeAdapter;

beforeEach(async () => {
  w = await createWorld();
  fake = createFakeAdapter();
});

const item = { kind: 'item', itemId: '' } as const;
const itemTarget = () => ({ ...item, itemId: w.itemId });

describe('reconcile with the fake adapter', () => {
  it('schedules the initial set at the absolute instant, with the channel set up first', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 180 });
    const result = await reconcile(w.db, fake, NOW);

    expect(fake.calls[0]).toEqual({ type: 'initialize' });
    expect(fake.writes()).toHaveLength(1);
    const [call] = fake.writes();
    expect(call).toMatchObject({ type: 'schedule', fireAt: '2026-05-02T05:00:00.000Z' });
    expect(call).toMatchObject({ title: expect.stringContaining('Kolezyum') as string });
    expect(result.scheduled).toHaveLength(1);
    const [row] = await getScheduledNotifications(w.db);
    expect(row).toMatchObject({ fire_at: '2026-05-02T05:00:00.000Z' });
    const [pending] = [...fake.pending.values()];
    expect(pending?.data).toMatchObject({
      v: 1,
      kind: 'reminder',
      target: 'item',
      targetId: w.itemId,
    });
  });

  it('a second run makes zero OS writes', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 180 });
    await reconcile(w.db, fake, NOW);
    fake.calls.length = 0;
    const again = await reconcile(w.db, fake, NOW);
    expect(fake.writes()).toEqual([]);
    expect(again.scheduled).toEqual([]);
    expect(await getScheduledNotifications(w.db)).toHaveLength(1);
  });

  it('moving the event cancels the old notification and schedules the new instant', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    const [oldKey] = [...fake.pending.keys()];
    fake.calls.length = 0;
    await updateItem(w.db, w.itemId, { startLocal: '2026-05-02T12:00' });
    await reconcile(w.db, fake, NOW);
    expect(
      fake
        .writes()
        .map((c) => c.type)
        .sort(),
    ).toEqual(['cancel', 'schedule']);
    expect(fake.pending.has(oldKey ?? '')).toBe(false);
    expect([...fake.pending.values()][0]?.fireAt).toBe('2026-05-02T09:00:00.000Z');
  });

  it('renaming the item replaces the notification (new content, new key)', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    fake.calls.length = 0;
    await updateItem(w.db, w.itemId, { title: 'Forum Romanum' });
    await reconcile(w.db, fake, NOW);
    expect(fake.pending.size).toBe(1);
    expect([...fake.pending.values()][0]?.title).toContain('Forum Romanum');
    expect(
      fake
        .writes()
        .map((c) => c.type)
        .sort(),
    ).toEqual(['cancel', 'schedule']);
  });

  it('deleting the reminder cancels its notification and empties the projection', async () => {
    const id = await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    await deleteReminder(w.db, id);
    await reconcile(w.db, fake, NOW);
    expect(fake.pending.size).toBe(0);
    expect(await getScheduledNotifications(w.db)).toEqual([]);
  });

  describe('overdue but still pending (Android may hold an inexact alarm for ~1h)', () => {
    // Fire time of a 60 min reminder on the 08:00Z item is 07:00Z.
    const LATE = new Date('2026-05-02T07:30:00Z');

    it('leaves a past-fire key alone on consecutive runs', async () => {
      await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
      await reconcile(w.db, fake, NOW);
      const [key] = [...fake.pending.keys()];
      fake.calls.length = 0;
      const first = await reconcile(w.db, fake, LATE);
      const second = await reconcile(w.db, fake, LATE);
      expect(fake.writes()).toEqual([]);
      expect(fake.pending.has(key ?? '')).toBe(true);
      expect(first.cancelled).toEqual([]);
      expect(second.scheduled).toEqual([]);
    });

    it('cancels it once the reminder is deleted', async () => {
      const id = await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
      await reconcile(w.db, fake, NOW);
      await deleteReminder(w.db, id);
      await reconcile(w.db, fake, LATE);
      expect(fake.pending.size).toBe(0);
    });

    it('cancels it when the event moved, and schedules the new instant', async () => {
      await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
      await reconcile(w.db, fake, NOW);
      await updateItem(w.db, w.itemId, { startLocal: '2026-05-02T14:00' });
      await reconcile(w.db, fake, LATE);
      expect(fake.pending.size).toBe(1);
      expect([...fake.pending.values()][0]?.fireAt).toBe('2026-05-02T11:00:00.000Z');
    });

    it('cancels it when permission is revoked', async () => {
      await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
      await reconcile(w.db, fake, NOW);
      fake.permission = 'denied';
      await reconcile(w.db, fake, LATE);
      expect(fake.pending.size).toBe(0);
    });
  });

  it('logout during a slow run leaves zero scheduled notifications', async () => {
    const t = itemTarget();
    await createReminder(w.db, { target: t, offsetMinutes: 60 });
    await createReminder(w.db, { target: t, offsetMinutes: 120 });
    await createReminder(w.db, { target: t, offsetMinutes: 180 });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = 0;
    const originalSchedule = fake.schedule;
    fake.schedule = async (request) => {
      entered += 1;
      await gate;
      return originalSchedule(request);
    };
    const reconciler = createReconciler((isActive) => {
      return reconcile(w.db, fake, NOW, isActive).then(() => undefined);
    }, 10);
    const unregister = registerReminderStopper(() => reconciler.stopAndDrain());

    const run = reconciler.runNow();
    while (entered === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    const logout = stopRemindersAndCancelAll(fake);
    release();
    await Promise.all([run, logout]);
    unregister();

    expect(fake.pending.size).toBe(0);
    expect(entered).toBe(1);
    const writes = fake.writes();
    expect(writes[writes.length - 1]).toEqual({ type: 'cancelAll' });
    expect(writes.filter((call) => call.type === 'schedule')).toHaveLength(1);
  });

  it('permission denied: reminders stay saved, nothing is scheduled, table is empty', async () => {
    fake.permission = 'denied';
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    const result = await reconcile(w.db, fake, NOW);
    expect(result.status).toBe('no_permission');
    expect(fake.writes()).toEqual([]);
    expect(await getScheduledNotifications(w.db)).toEqual([]);
    expect(await w.db.getAllAsync('SELECT id FROM reminders')).toHaveLength(1);
    expect(result.desired).toHaveLength(1);
  });

  it('revoking permission later cancels what was scheduled', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    fake.permission = 'denied';
    await reconcile(w.db, fake, NOW);
    expect(fake.pending.size).toBe(0);
  });

  it('reschedules a notification the OS lost', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    for (const key of [...fake.pending.keys()]) fake.dropPending(key);
    fake.calls.length = 0;
    await reconcile(w.db, fake, NOW);
    expect(fake.writes().map((c) => c.type)).toEqual(['schedule']);
    expect(fake.pending.size).toBe(1);
  });

  it('cancels foreign rem: leftovers (e.g. another account) but leaves other identifiers alone', async () => {
    const foreign = (key: string) => ({
      key,
      title: 't',
      body: 'b',
      fireAt: '2026-06-01T00:00:00.000Z',
      data: {
        v: 1 as const,
        kind: 'reminder' as const,
        reminderId: 'ghost',
        tripId: 't',
        target: 'item' as const,
        targetId: 'x',
      },
    });
    fake.pending.set('rem:ghost:1:abc', foreign('rem:ghost:1:abc'));
    fake.pending.set('dev:test:1', foreign('dev:test:1'));
    await reconcile(w.db, fake, NOW);
    expect([...fake.pending.keys()]).toEqual(['dev:test:1']);
  });

  it('a changed exact-alarm grant cancels and reschedules everything', async () => {
    fake.exactAlarm = 'denied';
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    fake.calls.length = 0;
    fake.exactAlarm = 'granted';
    const result = await reconcile(w.db, fake, NOW);
    expect(result.fullReschedule).toBe(true);
    expect(
      fake
        .writes()
        .map((c) => c.type)
        .sort(),
    ).toEqual(['cancel', 'schedule']);
    // Same grant again: nothing to do.
    fake.calls.length = 0;
    await reconcile(w.db, fake, NOW);
    expect(fake.writes()).toEqual([]);
  });

  it('a revoked grant shows the hint again', async () => {
    await reconcile(w.db, fake, NOW);
    expect(await getMeta(w.db, META_EXACT_STATE)).toBe('granted');
    await setMeta(w.db, META_EXACT_HINT_DISMISSED, '1');
    fake.exactAlarm = 'denied';
    await reconcile(w.db, fake, NOW);
    expect(await getMeta(w.db, META_EXACT_HINT_DISMISSED)).toBe('0');
  });

  it('is independent of the device timezone: the same instant under another TZ', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    const original = process.env.TZ;
    try {
      process.env.TZ = 'America/Los_Angeles';
      await reconcile(w.db, fake, NOW);
      expect([...fake.pending.values()][0]?.fireAt).toBe('2026-05-02T07:00:00.000Z');
    } finally {
      process.env.TZ = original;
    }
  });

  it('stay check-in and check-out are scheduled in the stay zone; clearing the time cancels', async () => {
    await createReminder(w.db, {
      target: { kind: 'stay', stayId: w.stayId },
      anchor: 'check_in',
      offsetMinutes: 60,
    });
    await reconcile(w.db, fake, NOW);
    expect([...fake.pending.values()][0]?.fireAt).toBe('2026-05-01T12:00:00.000Z');
    await updateStay(w.db, w.stayId, { checkInTime: null });
    const result = await reconcile(w.db, fake, NOW);
    expect(fake.pending.size).toBe(0);
    expect(result.skipped).toEqual([expect.objectContaining({ reason: 'no_time' })]);
  });

  it('logout cancels everything, and a failing OS call never blocks it', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    await reconcile(w.db, fake, NOW);
    await cancelAllReminderNotifications(fake);
    expect(fake.pending.size).toBe(0);
    await expect(
      cancelAllReminderNotifications({
        ...fake,
        cancelAll: async () => {
          throw new Error('boom');
        },
      }),
    ).resolves.toBeUndefined();
  });

  it('web (no-op adapter): computes the desired set, makes no calls, scheduled table stays empty', async () => {
    await createReminder(w.db, { target: itemTarget(), offsetMinutes: 60 });
    const spy = jest.spyOn(noopAdapter, 'schedule');
    const result = await reconcile(w.db, noopAdapter, NOW);
    expect(result.status).toBe('unsupported');
    expect(result.permission).toBe('unsupported');
    expect(result.desired).toHaveLength(1);
    expect(spy).not.toHaveBeenCalled();
    expect(await getScheduledNotifications(w.db)).toEqual([]);
  });

  it('one failing schedule is reported, the rest still go, and the next run retries it', async () => {
    const t = { kind: 'item', itemId: w.itemId } as const;
    await createReminder(w.db, { target: t, offsetMinutes: 60 });
    await createReminder(w.db, { target: t, offsetMinutes: 120 });
    const original = fake.schedule;
    let failed = false;
    fake.schedule = async (request) => {
      if (!failed) {
        failed = true;
        throw new Error('os');
      }
      return original(request);
    };
    const first = await reconcile(w.db, fake, NOW);
    expect(first.failed).toHaveLength(1);
    expect(fake.pending.size).toBe(1);
    await reconcile(w.db, fake, NOW);
    expect(fake.pending.size).toBe(2);
    expect(await getScheduledNotifications(w.db)).toHaveLength(2);
  });
});
