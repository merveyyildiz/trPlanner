import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createItem, deleteItem } from '@/features/itinerary/operations';
import { createMeal } from '@/features/meals/operations';
import { createStay, deleteStay } from '@/features/stays/operations';
import { createTransport } from '@/features/transport/operations';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip, deleteTrip, updateTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { createNote, deleteNote, NOTE_MESSAGES, updateNote, ValidationError } from '../operations';
import {
  getLiveNote,
  getNotesForTarget,
  getPinnedNotesByTripId,
  getVisibleNoteById,
} from '../repository';
import { noteTargetOf } from '../types';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let db: SQLiteDatabase;
let tripId: string;
let dayId: string;
let day3Id: string;
let itemId: string;
let stayId: string;

const outbox = async (): Promise<
  { entity: string; op: string; patch: Record<string, unknown> }[]
> =>
  (await getOutboxEntries(db)).map((e) => ({
    entity: e.entity,
    op: e.op,
    patch: JSON.parse(e.patch) as Record<string, unknown>,
  }));

async function markAllSynced(): Promise<void> {
  await clearOutbox(db);
  for (const table of [
    'trips',
    'destinations',
    'trip_days',
    'itinerary_items',
    'stays',
    'transport',
    'meal_details',
    'notes',
  ]) {
    await db.runAsync(`UPDATE ${table} SET version = 1`);
  }
}

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  tripId = await createTrip(db, {
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  const days = await getDaysByTripId(db, tripId);
  dayId = days[0]?.id ?? '';
  day3Id = days[2]?.id ?? '';
  itemId = await createItem(db, { tripId, dayId, kind: 'activity', title: 'Kolezyum' });
  stayId = await createStay(db, {
    tripId,
    name: 'Hotel Astoria',
    checkInDate: '2026-05-01',
    checkOutDate: '2026-05-03',
  });
  await markAllSynced();
});

describe('createNote', () => {
  it('writes the row and one create entry for each of the five levels', async () => {
    const transportId = await createTransport(db, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
    });
    await clearOutbox(db);
    const targets = [
      { kind: 'trip', tripId },
      { kind: 'day', dayId },
      { kind: 'item', itemId },
      { kind: 'stay', stayId },
      // A transport note is a note on the transport's item (ADR 0017).
      { kind: 'item', itemId: transportId },
    ] as const;
    for (const target of targets) {
      await createNote(db, { target, body: `not ${target.kind}` });
    }

    const entries = await outbox();
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual(Array(5).fill('notes:create'));
    expect(entries.map((e) => e.patch)).toEqual([
      {
        trip_id: tripId,
        day_id: null,
        item_id: null,
        stay_id: null,
        body: 'not trip',
        pinned: false,
      },
      {
        trip_id: tripId,
        day_id: dayId,
        item_id: null,
        stay_id: null,
        body: 'not day',
        pinned: false,
      },
      {
        trip_id: tripId,
        day_id: null,
        item_id: itemId,
        stay_id: null,
        body: 'not item',
        pinned: false,
      },
      {
        trip_id: tripId,
        day_id: null,
        item_id: null,
        stay_id: stayId,
        body: 'not stay',
        pinned: false,
      },
      {
        trip_id: tripId,
        day_id: null,
        item_id: transportId,
        stay_id: null,
        body: 'not item',
        pinned: false,
      },
    ]);
    for (const target of targets) {
      expect(await getNotesForTarget(db, target)).toHaveLength(1);
    }
  });

  it('stores pinned and trims the body but keeps inner line breaks', async () => {
    const id = await createNote(db, {
      target: { kind: 'trip', tripId },
      body: '  satır 1\nsatır 2 \n',
      pinned: true,
    });
    expect(await getLiveNote(db, id)).toMatchObject({
      body: 'satır 1\nsatır 2',
      pinned: true,
      version: 0,
    });
  });

  it('rejects an empty or too long body and a missing target, writing nothing', async () => {
    const target = { kind: 'trip', tripId } as const;
    await expect(createNote(db, { target, body: '  \n ' })).rejects.toThrow(NOTE_MESSAGES.empty);
    await expect(createNote(db, { target, body: 'x'.repeat(10_001) })).rejects.toThrow(
      NOTE_MESSAGES.tooLong,
    );
    await createNote(db, { target, body: 'x'.repeat(10_000) });
    await clearOutbox(db);
    await expect(
      createNote(db, { target: { kind: 'item', itemId: 'missing' }, body: 'a' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await deleteItem(db, itemId);
    await expect(createNote(db, { target: { kind: 'item', itemId }, body: 'a' })).rejects.toThrow(
      NOTE_MESSAGES.targetNotFound,
    );
    expect(await outbox()).toEqual([expect.objectContaining({ entity: 'itinerary_items' })]);
  });
});

describe('updateNote and deleteNote', () => {
  it('queues only the changed fields with the old values as base', async () => {
    const id = await createNote(db, { target: { kind: 'day', dayId }, body: 'eski' });
    await markAllSynced();

    await updateNote(db, id, { body: 'yeni', pinned: true });
    await updateNote(db, id, { pinned: true });

    const entries = await getOutboxEntries(db);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ entity: 'notes', op: 'update', base_version: 1 });
    expect(JSON.parse(entries[0]?.patch ?? '{}')).toEqual({ body: 'yeni', pinned: true });
    expect(JSON.parse(entries[0]?.base_snapshot ?? '{}')).toEqual({ body: 'eski', pinned: false });
    expect(await getVisibleNoteById(db, id)).toMatchObject({ body: 'yeni', pinned: true });
  });

  it('folds edits of a never-synced note into its create', async () => {
    const id = await createNote(db, { target: { kind: 'trip', tripId }, body: 'a' });
    await updateNote(db, id, { body: 'b' });
    const entries = await outbox();
    expect(entries).toEqual([
      expect.objectContaining({ op: 'create', patch: expect.objectContaining({ body: 'b' }) }),
    ]);
  });

  it('rejects an empty body and an unknown note', async () => {
    const id = await createNote(db, { target: { kind: 'trip', tripId }, body: 'a' });
    await expect(updateNote(db, id, { body: ' ' })).rejects.toThrow(NOTE_MESSAGES.empty);
    await expect(updateNote(db, 'nope', { body: 'x' })).rejects.toThrow(NOTE_MESSAGES.notFound);
  });

  it('delete tombstones the note and queues a delete; a never-synced note queues nothing', async () => {
    const synced = await createNote(db, { target: { kind: 'trip', tripId }, body: 'a' });
    await markAllSynced();
    const fresh = await createNote(db, { target: { kind: 'trip', tripId }, body: 'b' });

    await deleteNote(db, synced);
    await deleteNote(db, fresh);
    await deleteNote(db, fresh);

    expect(await outbox()).toEqual([{ entity: 'notes', op: 'delete', patch: {} }]);
    expect(await getNotesForTarget(db, { kind: 'trip', tripId })).toEqual([]);
  });
});

describe('reads', () => {
  it('orders by newest edit and keeps targets apart', async () => {
    const a = await createNote(db, { target: { kind: 'day', dayId }, body: 'a' });
    const b = await createNote(db, { target: { kind: 'day', dayId }, body: 'b' });
    await createNote(db, { target: { kind: 'trip', tripId }, body: 'trip' });
    await db.runAsync("UPDATE notes SET updated_at = '2026-01-01T00:00:00.000Z' WHERE id = ?", b);
    await db.runAsync("UPDATE notes SET updated_at = '2026-01-02T00:00:00.000Z' WHERE id = ?", a);

    expect((await getNotesForTarget(db, { kind: 'day', dayId })).map((n) => n.id)).toEqual([a, b]);
    expect((await getNotesForTarget(db, { kind: 'trip', tripId })).map((n) => n.body)).toEqual([
      'trip',
    ]);
  });

  it('lists pinned notes of all levels with their source label inputs', async () => {
    await createNote(db, { target: { kind: 'trip', tripId }, body: 'genel', pinned: true });
    await createNote(db, { target: { kind: 'day', dayId }, body: 'gün', pinned: true });
    await createNote(db, { target: { kind: 'item', itemId }, body: 'öğe', pinned: true });
    await createNote(db, { target: { kind: 'stay', stayId }, body: 'otel', pinned: true });
    await createNote(db, { target: { kind: 'trip', tripId }, body: 'sabit değil' });
    const stamp = (body: string, at: string): Promise<unknown> =>
      db.runAsync('UPDATE notes SET updated_at = ? WHERE body = ?', at, body);
    await stamp('genel', '2026-02-01T00:00:00.000Z');
    await stamp('gün', '2026-02-04T00:00:00.000Z');
    await stamp('öğe', '2026-02-03T00:00:00.000Z');
    await stamp('otel', '2026-02-02T00:00:00.000Z');

    const pinned = await getPinnedNotesByTripId(db, tripId);

    expect(pinned.map((p) => p.note.body)).toEqual(['gün', 'öğe', 'otel', 'genel']);
    expect(pinned.map((p) => p.target)).toEqual([
      { kind: 'day', dayId },
      { kind: 'item', itemId },
      { kind: 'stay', stayId },
      { kind: 'trip', tripId },
    ]);
    expect(pinned[0]).toMatchObject({ date: '2026-05-01' });
    expect(pinned[1]).toMatchObject({ title: 'Kolezyum' });
    expect(pinned[2]).toMatchObject({ title: 'Hotel Astoria' });
    expect(
      noteTargetOf(pinned[3]?.note ?? { trip_id: '', day_id: 'x', item_id: null, stay_id: null }),
    ).toEqual({
      kind: 'trip',
      tripId,
    });
  });
});

describe('cascades on the device', () => {
  it('item delete hides its notes without queueing a note delete', async () => {
    const id = await createNote(db, { target: { kind: 'item', itemId }, body: 'x', pinned: true });
    await markAllSynced();

    await deleteItem(db, itemId);

    expect(await outbox()).toEqual([{ entity: 'itinerary_items', op: 'delete', patch: {} }]);
    expect(await getNotesForTarget(db, { kind: 'item', itemId })).toEqual([]);
    expect(await getVisibleNoteById(db, id)).toBeNull();
    expect(await getPinnedNotesByTripId(db, tripId)).toEqual([]);
    // The row itself is untouched, so "keep the updated item" restores the note with the item.
    expect(await getLiveNote(db, id)).not.toBeNull();
    await db.runAsync('UPDATE itinerary_items SET deleted_at = NULL WHERE id = ?', itemId);
    expect(await getVisibleNoteById(db, id)).not.toBeNull();
  });

  it('stay delete hides its notes without queueing a note delete', async () => {
    await createNote(db, { target: { kind: 'stay', stayId }, body: 'x' });
    await markAllSynced();
    await deleteStay(db, stayId);
    expect(await outbox()).toEqual([{ entity: 'stays', op: 'delete', patch: {} }]);
    expect(await getNotesForTarget(db, { kind: 'stay', stayId })).toEqual([]);
  });

  it('deleting a never-synced item drops its queued note creates', async () => {
    const fresh = await createItem(db, { tripId, dayId, kind: 'meal', title: 'Yeni' });
    const id = await createNote(db, { target: { kind: 'item', itemId: fresh }, body: 'x' });
    await deleteItem(db, fresh);
    expect(await outbox()).toEqual([]);
    expect(await getLiveNote(db, id)).toBeNull();
  });

  it('deleting a never-synced stay drops its queued note creates', async () => {
    const fresh = await createStay(db, {
      tripId,
      name: 'Yeni',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-02',
    });
    await createNote(db, { target: { kind: 'stay', stayId: fresh }, body: 'x' });
    await deleteStay(db, fresh);
    expect((await outbox()).filter((e) => e.entity !== 'stays' || e.op !== 'create')).toEqual([]);
    expect((await outbox()).map((e) => e.entity)).not.toContain('notes');
  });

  it('a removed day shows its notes as trip-level notes; nothing is rewritten or queued', async () => {
    const id = await createNote(db, { target: { kind: 'day', dayId: day3Id }, body: 'gün 3' });
    await markAllSynced();

    await updateTrip(db, tripId, { endDate: '2026-05-02' });

    expect((await outbox()).map((e) => e.entity)).not.toContain('notes');
    expect(await getNotesForTarget(db, { kind: 'day', dayId: day3Id })).toEqual([]);
    expect((await getNotesForTarget(db, { kind: 'trip', tripId })).map((n) => n.id)).toEqual([id]);
    expect(await getVisibleNoteById(db, id)).toMatchObject({ day_id: null });
    // The stored row still names its day, so keeping the day restores the original target.
    expect(await getLiveNote(db, id)).toMatchObject({ day_id: day3Id });
    // Editing it works and keeps the stored target.
    await updateNote(db, id, { body: 'düzenlendi' });
    expect(await getLiveNote(db, id)).toMatchObject({ day_id: day3Id, body: 'düzenlendi' });
  });

  it('trip delete hides notes and meal details locally and queues only the trip delete', async () => {
    const meal = await createMeal(db, { tripId, dayId, title: 'Akşam', mealType: 'dinner' });
    await createNote(db, { target: { kind: 'trip', tripId }, body: 'genel', pinned: true });
    await createNote(db, { target: { kind: 'item', itemId: meal }, body: 'öğün notu' });
    await markAllSynced();

    await deleteTrip(db, tripId);

    expect(await outbox()).toEqual([{ entity: 'trips', op: 'delete', patch: {} }]);
    for (const table of ['notes', 'meal_details']) {
      const live = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM ${table} WHERE deleted_at IS NULL`,
      );
      expect(live?.count).toBe(0);
    }
  });

  it('deleting a never-synced trip drops queued notes and meal details too', async () => {
    const fresh = await createTrip(db, {
      name: 'Yeni',
      primaryTimezone: 'Europe/Rome',
    });
    await createNote(db, { target: { kind: 'trip', tripId: fresh }, body: 'x' });
    await deleteTrip(db, fresh);
    expect(
      (await outbox()).filter((e) => e.entity === 'notes' || e.entity === 'meal_details'),
    ).toEqual([]);
  });
});
