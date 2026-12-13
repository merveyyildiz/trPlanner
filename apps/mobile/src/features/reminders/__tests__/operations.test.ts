import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { deleteItem, updateItem } from '@/features/itinerary/operations';
import { deleteStay, createStay } from '@/features/stays/operations';
import { restoreTripChildren } from '@/features/trips/trip-cascade';
import { deleteTrip } from '@/features/trips/trip-operations';
import { createItem } from '@/features/itinerary/operations';
import { ensureDatabaseOwner } from '@/features/trips/sync-meta-repository';

import {
  createReminder,
  deleteReminder,
  REMINDER_MESSAGES,
  updateReminder,
  ValidationError,
} from '../operations';
import {
  countVisibleRemindersForTarget,
  getReminderSources,
  getRemindersForTarget,
  getVisibleReminderById,
} from '../repository';
import { activeKeysOf } from '../active-targets';
import { getReminderSourcesForDay } from '../repository';
import { createWorld, markAllSynced, type World } from '@/test-utils/reminder-fixtures';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const outbox = async (): Promise<
  { entity: string; op: string; patch: Record<string, unknown> }[]
> =>
  (await getOutboxEntries(w.db)).map((e) => ({
    entity: e.entity,
    op: e.op,
    patch: JSON.parse(e.patch) as Record<string, unknown>,
  }));

describe('createReminder', () => {
  it('writes the row and one create entry in the same transaction', async () => {
    const id = await createReminder(w.db, {
      target: { kind: 'item', itemId: w.itemId },
      offsetMinutes: 180,
    });
    expect(await outbox()).toEqual([
      {
        entity: 'reminders',
        op: 'create',
        patch: {
          trip_id: w.tripId,
          item_id: w.itemId,
          stay_id: null,
          anchor: 'start',
          offset_minutes: 180,
          enabled: true,
        },
      },
    ]);
    expect(await getVisibleReminderById(w.db, id)).toMatchObject({ enabled: true, version: 0 });
  });

  it('refuses a 6th reminder on an item and allows it after a delete', async () => {
    const target = { kind: 'item', itemId: w.itemId } as const;
    const ids: string[] = [];
    for (const offset of [0, 10, 20, 30, 40]) {
      ids.push(await createReminder(w.db, { target, offsetMinutes: offset }));
    }
    await expect(createReminder(w.db, { target, offsetMinutes: 50 })).rejects.toThrow(
      REMINDER_MESSAGES.limit,
    );
    await deleteReminder(w.db, ids[0] ?? '');
    await createReminder(w.db, { target, offsetMinutes: 50 });
    expect(await countVisibleRemindersForTarget(w.db, target)).toBe(5);
  });

  it('counts a stay across both anchors', async () => {
    const target = { kind: 'stay', stayId: w.stayId } as const;
    await createReminder(w.db, { target, anchor: 'check_in', offsetMinutes: 60 });
    await createReminder(w.db, { target, anchor: 'check_in', offsetMinutes: 120 });
    await createReminder(w.db, { target, anchor: 'check_in', offsetMinutes: 180 });
    await createReminder(w.db, { target, anchor: 'check_out', offsetMinutes: 60 });
    await createReminder(w.db, { target, anchor: 'check_out', offsetMinutes: 120 });
    await expect(
      createReminder(w.db, { target, anchor: 'check_out', offsetMinutes: 180 }),
    ).rejects.toThrow(REMINDER_MESSAGES.limit);
  });

  it('refuses an identical target + anchor + offset, but the same offset on the other anchor is fine', async () => {
    const target = { kind: 'stay', stayId: w.stayId } as const;
    await createReminder(w.db, { target, anchor: 'check_in', offsetMinutes: 60 });
    await expect(
      createReminder(w.db, { target, anchor: 'check_in', offsetMinutes: 60 }),
    ).rejects.toThrow(REMINDER_MESSAGES.duplicate);
    await createReminder(w.db, { target, anchor: 'check_out', offsetMinutes: 60 });
  });

  it('validates range, anchor and the target being timed', async () => {
    const target = { kind: 'item', itemId: w.itemId } as const;
    await expect(createReminder(w.db, { target, offsetMinutes: -1 })).rejects.toThrow(
      ValidationError,
    );
    await expect(createReminder(w.db, { target, offsetMinutes: 10_081 })).rejects.toThrow(
      REMINDER_MESSAGES.range,
    );
    await expect(
      createReminder(w.db, { target: { kind: 'stay', stayId: w.stayId }, offsetMinutes: 5 }),
    ).rejects.toThrow(REMINDER_MESSAGES.anchorMissing);
    const untimed = await createItem(w.db, {
      tripId: w.tripId,
      dayId: w.dayIds[0] ?? null,
      kind: 'activity',
      title: 'Serbest',
    });
    await expect(
      createReminder(w.db, { target: { kind: 'item', itemId: untimed }, offsetMinutes: 5 }),
    ).rejects.toThrow(REMINDER_MESSAGES.noTime);
    const idea = await createItem(w.db, {
      tripId: w.tripId,
      dayId: null,
      kind: 'activity',
      title: 'Fikir',
      startLocal: '2026-05-02T10:00',
    });
    await expect(
      createReminder(w.db, { target: { kind: 'item', itemId: idea }, offsetMinutes: 5 }),
    ).rejects.toThrow(REMINDER_MESSAGES.idea);
    expect((await outbox()).filter((e) => e.entity === 'reminders')).toEqual([]);
  });
});

describe('updateReminder / deleteReminder', () => {
  it('queues only the changed offset with its base snapshot, and nothing for a no-op', async () => {
    const id = await createReminder(w.db, {
      target: { kind: 'item', itemId: w.itemId },
      offsetMinutes: 60,
    });
    await markAllSynced(w.db);
    await updateReminder(w.db, id, { offsetMinutes: 60 });
    expect(await outbox()).toEqual([]);
    await updateReminder(w.db, id, { offsetMinutes: 30 });
    const [entry] = await getOutboxEntries(w.db);
    expect(entry).toMatchObject({ entity: 'reminders', op: 'update', base_version: 1 });
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({ offset_minutes: 30 });
    expect(JSON.parse(entry?.base_snapshot ?? '{}')).toEqual({ offset_minutes: 60 });
  });

  it('refuses moving onto an offset a sibling already has', async () => {
    const target = { kind: 'item', itemId: w.itemId } as const;
    await createReminder(w.db, { target, offsetMinutes: 60 });
    const other = await createReminder(w.db, { target, offsetMinutes: 30 });
    await expect(updateReminder(w.db, other, { offsetMinutes: 60 })).rejects.toThrow(
      REMINDER_MESSAGES.duplicate,
    );
  });

  it('queues a delete and hides the row; deleting a never-synced reminder folds away', async () => {
    const target = { kind: 'item', itemId: w.itemId } as const;
    const id = await createReminder(w.db, { target, offsetMinutes: 60 });
    await deleteReminder(w.db, id);
    expect(await getRemindersForTarget(w.db, target)).toEqual([]);
    expect(await outbox()).toEqual([]);
    const synced = await createReminder(w.db, { target, offsetMinutes: 15 });
    await markAllSynced(w.db);
    await deleteReminder(w.db, synced);
    expect((await outbox()).map((e) => e.op)).toEqual(['delete']);
  });
});

describe('cascades through the live-parent join', () => {
  it('item delete hides its reminders and queues no reminder delete', async () => {
    const target = { kind: 'item', itemId: w.itemId } as const;
    await createReminder(w.db, { target, offsetMinutes: 60 });
    await markAllSynced(w.db);
    await deleteItem(w.db, w.itemId);
    expect(await getRemindersForTarget(w.db, target)).toEqual([]);
    expect(await getReminderSources(w.db)).toEqual([]);
    expect((await outbox()).map((e) => `${e.entity}:${e.op}`)).toEqual(['itinerary_items:delete']);
  });

  it('stay delete hides its reminders and queues no reminder delete', async () => {
    const target = { kind: 'stay', stayId: w.stayId } as const;
    await createReminder(w.db, { target, anchor: 'check_in', offsetMinutes: 60 });
    await markAllSynced(w.db);
    await deleteStay(w.db, w.stayId);
    expect(await getRemindersForTarget(w.db, target)).toEqual([]);
    expect((await outbox()).map((e) => `${e.entity}:${e.op}`)).toEqual(['stays:delete']);
  });

  it('never-synced parent: queued reminder writes are dropped and the rows tombstoned', async () => {
    const itemId = await createItem(w.db, {
      tripId: w.tripId,
      dayId: w.dayIds[0] ?? null,
      kind: 'activity',
      title: 'Yeni',
      startLocal: '2026-05-01T09:00',
    });
    await createReminder(w.db, { target: { kind: 'item', itemId }, offsetMinutes: 30 });
    await deleteItem(w.db, itemId);
    expect(await outbox()).toEqual([]);
    const row = await w.db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM reminders',
    );
    expect(row?.deleted_at).not.toBeNull();
  });

  it('a stay created and deleted offline leaves no reminder writes', async () => {
    const stayId = await createStay(w.db, {
      tripId: w.tripId,
      name: 'Geçici',
      checkInDate: '2026-05-01',
      checkInTime: '14:00',
      checkOutDate: '2026-05-02',
    });
    await createReminder(w.db, {
      target: { kind: 'stay', stayId },
      anchor: 'check_in',
      offsetMinutes: 30,
    });
    await deleteStay(w.db, stayId);
    expect((await outbox()).filter((e) => e.entity === 'reminders')).toEqual([]);
  });

  it('trip delete hides reminders and "keep the trip" restores them', async () => {
    const target = { kind: 'item', itemId: w.itemId } as const;
    await createReminder(w.db, { target, offsetMinutes: 60 });
    await markAllSynced(w.db);
    await deleteTrip(w.db, w.tripId);
    expect(await getReminderSources(w.db)).toEqual([]);
    const stamped = await w.db.getFirstAsync<{ deleted_at: string }>(
      'SELECT deleted_at FROM reminders',
    );
    expect(stamped?.deleted_at).toBeTruthy();
    await w.db.withTransactionAsync(async () => {
      await restoreTripChildren(w.db, w.tripId, stamped?.deleted_at ?? '');
    });
    await w.db.runAsync('UPDATE trips SET deleted_at = NULL');
    expect(await getRemindersForTarget(w.db, target)).toHaveLength(1);
  });

  it('owner switch clears reminders and scheduled notifications', async () => {
    await ensureDatabaseOwner(w.db, 'user-a');
    await createReminder(w.db, { target: { kind: 'item', itemId: w.itemId }, offsetMinutes: 60 });
    await w.db.runAsync(
      `INSERT INTO scheduled_notifications (key, reminder_id, trip_id, fire_at, title, scheduled_at)
       VALUES ('rem:x', 'r', 't', 'f', 'T', 's')`,
    );
    await ensureDatabaseOwner(w.db, 'user-b');
    expect(await w.db.getAllAsync('SELECT * FROM reminders')).toEqual([]);
    expect(await w.db.getAllAsync('SELECT * FROM scheduled_notifications')).toEqual([]);
  });
});

describe('active targets (timeline bell)', () => {
  const before = new Date('2026-05-02T05:00:00Z');

  async function activeFor(dayIndex: number, now: Date): Promise<string[]> {
    const day = await getReminderSourcesForDay(w.db, w.dayIds[dayIndex] ?? '');
    return day === null ? [] : [...activeKeysOf(day.sources, day.date, now)].sort();
  }

  it('lists future reminders of items on the day and stay anchors on their own day', async () => {
    await createReminder(w.db, { target: { kind: 'item', itemId: w.itemId }, offsetMinutes: 60 });
    await createReminder(w.db, {
      target: { kind: 'stay', stayId: w.stayId },
      anchor: 'check_in',
      offsetMinutes: 60,
    });
    await createReminder(w.db, {
      target: { kind: 'stay', stayId: w.stayId },
      anchor: 'check_out',
      offsetMinutes: 60,
    });
    const now = new Date('2026-04-30T00:00:00Z');
    expect(await activeFor(1, now)).toEqual([`item:${w.itemId}`]);
    expect(await activeFor(0, now)).toEqual([`stay:${w.stayId}:check_in`]);
    expect(await activeFor(2, now)).toEqual([`stay:${w.stayId}:check_out`]);
  });

  it('excludes past, untimed and idea reminders', async () => {
    const id = await createReminder(w.db, {
      target: { kind: 'item', itemId: w.itemId },
      offsetMinutes: 60,
    });
    expect(await activeFor(1, before)).toEqual([`item:${w.itemId}`]);
    // fire = 07:00Z; at 07:00:00 exactly it is no longer in the future.
    expect(await activeFor(1, new Date('2026-05-02T07:00:00Z'))).toEqual([]);
    await w.db.runAsync('UPDATE reminders SET enabled = 0 WHERE id = ?', id);
    expect(await activeFor(1, before)).toEqual([]);
    await w.db.runAsync('UPDATE reminders SET enabled = 1');
    await updateItem(w.db, w.itemId, { startLocal: null });
    expect(await activeFor(1, before)).toEqual([]);
  });
});
