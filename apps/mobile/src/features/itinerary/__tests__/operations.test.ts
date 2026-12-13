import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip, deleteTrip, updateTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import {
  clearItemTime,
  createItem,
  deleteItem,
  moveItemToDay,
  moveItemToIdeas,
  placeItemByTime,
  reorderItem,
  restoreItemPlacement,
  updateItem,
  ValidationError,
} from '../operations';
import { getIdeasByTripId, getItemById, getItemCounts, getItemsByDayId } from '../repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let db: SQLiteDatabase;
let tripId: string;
let day1: string;
let day2: string;
let day3: string;

// Pretends everything queued so far reached the server, so later edits are real updates.
async function markAllSynced(): Promise<void> {
  await clearOutbox(db);
  for (const table of ['trips', 'destinations', 'trip_days', 'itinerary_items']) {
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
  [day1, day2, day3] = (await getDaysByTripId(db, tripId)).map((d) => d.id) as [
    string,
    string,
    string,
  ];
});

const add = (
  title: string,
  extra: Partial<Parameters<typeof createItem>[1]> = {},
  dayId: string | null = day1,
): Promise<string> => createItem(db, { tripId, dayId, kind: 'activity', title, ...extra });

const titles = async (dayId: string): Promise<string[]> =>
  (await getItemsByDayId(db, dayId)).map((i) => i.title);

describe('createItem', () => {
  it('appends untimed items to the end and queues a create with the wire patch', async () => {
    await add('A');
    const b = await add('B');

    expect(await titles(day1)).toEqual(['A', 'B']);
    const entries = (await getOutboxEntries(db)).filter((e) => e.entity === 'itinerary_items');
    expect(entries.map((e) => e.op)).toEqual(['create', 'create']);
    expect(JSON.parse(entries[1]?.patch ?? '{}')).toMatchObject({
      trip_id: tripId,
      day_id: day1,
      kind: 'activity',
      title: 'B',
      start_local: null,
      start_tz: null,
    });
    expect(entries[1]?.entity_id).toBe(b);
    expect(entries[1]?.base_version).toBe(0);
  });

  it("stores times in the day's zone and places a timed item after its chronological peer", async () => {
    await add('Sabah', { startLocal: '2026-05-01T09:00' });
    await add('Notsuz');
    await add('Akşam', { startLocal: '2026-05-01T19:00' });
    // Timed items go after the last timed item that starts no later (here Sabah for 19:00 and 12:00), so untimed rows keep their neighbours.
    await add('Öğle', { startLocal: '2026-05-01T12:00' });

    expect(await titles(day1)).toEqual(['Sabah', 'Öğle', 'Akşam', 'Notsuz']);
    const [first] = await getItemsByDayId(db, day1);
    expect(first).toMatchObject({ start_tz: 'Europe/Rome', end_local: null, end_tz: null });
  });

  it('puts an item earlier than every timed item in front of them', async () => {
    await add('Geç', { startLocal: '2026-05-01T18:00' });
    await add('Erken', { startLocal: '2026-05-01T07:00' });
    expect(await titles(day1)).toEqual(['Erken', 'Geç']);
  });

  it('creates ideas with the trip zone and places them separately from days', async () => {
    await add('Fikir', { startLocal: '2026-05-01T10:00' }, null);
    expect((await getIdeasByTripId(db, tripId)).map((i) => i.title)).toEqual(['Fikir']);
    expect((await getIdeasByTripId(db, tripId))[0]?.start_tz).toBe('Europe/Rome');
    expect(await titles(day1)).toEqual([]);
  });

  it('rejects invalid input without writing anything', async () => {
    await expect(add('   ')).rejects.toBeInstanceOf(ValidationError);
    await expect(add('Bitiş', { endLocal: '2026-05-01T10:00' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      add('Ters', { startLocal: '2026-05-01T10:00', endLocal: '2026-05-01T09:00' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(add('Para', { costMinor: 100 })).rejects.toBeInstanceOf(ValidationError);
    expect(await titles(day1)).toEqual([]);
    expect((await getOutboxEntries(db)).filter((e) => e.entity === 'itinerary_items')).toHaveLength(
      0,
    );
  });
});

describe('updateItem', () => {
  it('sends only changed fields with the base snapshot and keeps the position', async () => {
    const a = await add('A', { startLocal: '2026-05-01T09:00' });
    await add('B');
    await markAllSynced();
    const before = await getItemById(db, a);

    await updateItem(db, a, { title: 'A2', description: 'not' });
    // Time edits never reorder the list.
    await updateItem(db, a, { startLocal: '2026-05-01T22:00' });

    const after = await getItemById(db, a);
    expect(after?.sort_key).toBe(before?.sort_key);
    expect(await titles(day1)).toEqual(['A2', 'B']);
    const [entry, ...rest] = await getOutboxEntries(db);
    expect(rest).toHaveLength(0);
    expect(entry?.op).toBe('update');
    expect(JSON.parse(entry?.patch ?? '{}')).toEqual({
      title: 'A2',
      description: 'not',
      start_local: '2026-05-01T22:00',
      start_tz: 'Europe/Rome',
    });
    expect(JSON.parse(entry?.base_snapshot ?? '{}')).toMatchObject({
      title: 'A',
      description: null,
      start_local: '2026-05-01T09:00',
    });
    expect(entry?.base_version).toBe(1);
  });

  it('sends cost and currency together, and clearing the start clears the end', async () => {
    const a = await add('A', {
      startLocal: '2026-05-01T09:00',
      endLocal: '2026-05-01T10:00',
    });
    await markAllSynced();

    await updateItem(db, a, { costMinor: 1250, costCurrency: 'EUR' });
    await updateItem(db, a, { startLocal: null });

    const item = await getItemById(db, a);
    expect(item).toMatchObject({
      cost_minor: 1250,
      cost_currency: 'EUR',
      start_local: null,
      end_local: null,
    });
    const patch = JSON.parse((await getOutboxEntries(db))[0]?.patch ?? '{}');
    expect(patch).toMatchObject({
      cost_minor: 1250,
      cost_currency: 'EUR',
      start_local: null,
      start_tz: null,
      end_local: null,
      end_tz: null,
    });
  });

  it('stores and sends the booking link with the scheme lower-cased, as the server stores it', async () => {
    const a = await add('A');
    await markAllSynced();

    await updateItem(db, a, { bookingUrl: 'HTTP://Example.com/R/1' });

    expect((await getItemById(db, a))?.booking_url).toBe('http://Example.com/R/1');
    const patch = JSON.parse((await getOutboxEntries(db))[0]?.patch ?? '{}');
    expect(patch).toEqual({ booking_url: 'http://Example.com/R/1' });
  });

  it('rejects an end before the start and a half cost pair', async () => {
    const a = await add('A', { startLocal: '2026-05-01T09:00' });
    await expect(updateItem(db, a, { endLocal: '2026-05-01T08:00' })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(updateItem(db, a, { costMinor: 5 })).rejects.toBeInstanceOf(ValidationError);
    expect((await getItemById(db, a))?.end_local).toBeNull();
  });

  it('writes nothing when nothing changed', async () => {
    const a = await add('A');
    await markAllSynced();
    await updateItem(db, a, { title: 'A' });
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('clears the time but keeps duration and position', async () => {
    const a = await add('A', {
      startLocal: '2026-05-01T09:00',
      endLocal: '2026-05-01T10:00',
      durationMinutes: 60,
    });
    await add('B');
    await clearItemTime(db, a);
    expect(await getItemById(db, a)).toMatchObject({
      start_local: null,
      start_tz: null,
      end_local: null,
      end_tz: null,
      duration_minutes: 60,
    });
    expect(await titles(day1)).toEqual(['A', 'B']);
  });
});

describe('deleteItem', () => {
  it('tombstones a synced item and queues a delete', async () => {
    const a = await add('A');
    await markAllSynced();
    await deleteItem(db, a);
    expect(await titles(day1)).toEqual([]);
    const row = await db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM itinerary_items WHERE id = ?',
      a,
    );
    expect(row?.deleted_at).not.toBeNull();
    const [entry] = await getOutboxEntries(db);
    expect(entry).toMatchObject({ op: 'delete', entity_id: a, base_version: 1 });
  });

  it('cancels an item that never reached the server', async () => {
    const a = await add('A');
    await deleteItem(db, a);
    expect((await getOutboxEntries(db)).some((e) => e.entity_id === a)).toBe(false);
  });
});

describe('reorderItem', () => {
  it('changes exactly one row and queues exactly one outbox entry', async () => {
    const a = await add('A');
    const b = await add('B');
    const c = await add('C');
    await markAllSynced();
    const rowsBefore = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM itinerary_items ORDER BY id',
    );

    // Drag C between A and B.
    await reorderItem(db, c, { afterItemId: a, beforeItemId: b });

    expect(await titles(day1)).toEqual(['A', 'C', 'B']);
    const rowsAfter = await db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM itinerary_items ORDER BY id',
    );
    const changedIds = rowsAfter
      .filter((row, i) => JSON.stringify(row) !== JSON.stringify(rowsBefore[i]))
      .map((row) => row.id);
    expect(changedIds).toEqual([c]);
    const entries = await getOutboxEntries(db);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ op: 'update', entity_id: c });
    expect(Object.keys(JSON.parse(entries[0]?.patch ?? '{}'))).toEqual(['sort_key']);
  });

  it('supports dropping at either end and writes nothing for an unchanged position', async () => {
    const a = await add('A');
    const b = await add('B');
    await markAllSynced();

    await reorderItem(db, b, { afterItemId: null, beforeItemId: a });
    expect(await titles(day1)).toEqual(['B', 'A']);
    await markAllSynced();

    await reorderItem(db, b, { afterItemId: null, beforeItemId: a });
    expect(await getOutboxEntries(db)).toHaveLength(0);
    await expect(reorderItem(db, b, { afterItemId: b, beforeItemId: null })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('does not reorder by time on its own', async () => {
    const evening = await add('Akşam', { startLocal: '2026-05-01T19:00' });
    const morning = await add('Sabah', { startLocal: '2026-05-01T07:00' });
    expect(await titles(day1)).toEqual(['Sabah', 'Akşam']);
    // The user drags the earlier item behind the later one; the app must accept that order.
    await reorderItem(db, morning, { afterItemId: evening, beforeItemId: null });
    expect(await titles(day1)).toEqual(['Akşam', 'Sabah']);
  });

  it('places one item by time on request without touching the others', async () => {
    await add('Sabah', { startLocal: '2026-05-01T09:00' });
    await add('Akşam', { startLocal: '2026-05-01T19:00' });
    const noon = await add('Öğle');
    await updateItem(db, noon, { startLocal: '2026-05-01T12:00' });
    expect(await titles(day1)).toEqual(['Sabah', 'Akşam', 'Öğle']);
    await markAllSynced();

    await placeItemByTime(db, noon);

    expect(await titles(day1)).toEqual(['Sabah', 'Öğle', 'Akşam']);
    expect(await getOutboxEntries(db)).toHaveLength(1);
  });
});

describe('moving between days', () => {
  it('keeps HH:mm, shifts the end by the same day delta and places a timed item by time', async () => {
    await add('Hedefte', { startLocal: '2026-05-03T08:00' }, day3);
    const trip = await add('Gece', {
      startLocal: '2026-05-01T23:00',
      endLocal: '2026-05-02T01:30',
    });
    await markAllSynced();

    const result = await moveItemToDay(db, trip, day3);

    expect(result.dstAdjusted).toBe(false);
    expect(await getItemById(db, trip)).toMatchObject({
      day_id: day3,
      start_local: '2026-05-03T23:00',
      end_local: '2026-05-04T01:30',
      start_tz: 'Europe/Rome',
    });
    expect(await titles(day3)).toEqual(['Hedefte', 'Gece']);
    const [entry, ...rest] = await getOutboxEntries(db);
    expect(rest).toHaveLength(0);
    expect(Object.keys(JSON.parse(entry?.patch ?? '{}')).sort()).toEqual([
      'day_id',
      'end_local',
      'end_tz',
      'sort_key',
      'start_local',
      'start_tz',
    ]);
  });

  it("follows the day's zone only when the item was in the source day's zone (3b)", async () => {
    await db.runAsync("UPDATE trip_days SET timezone = 'Asia/Tokyo' WHERE id = ?", day2);
    const follows = await add('Kahvaltı', { startLocal: '2026-05-01T09:00' });
    const keeps = await add('Uçuş', { startLocal: '2026-05-01T10:00' });
    await db.runAsync(
      "UPDATE itinerary_items SET start_tz = 'America/New_York' WHERE id = ?",
      keeps,
    );

    await moveItemToDay(db, follows, day2);
    await moveItemToDay(db, keeps, day2);

    expect(await getItemById(db, follows)).toMatchObject({
      start_local: '2026-05-02T09:00',
      start_tz: 'Asia/Tokyo',
    });
    expect(await getItemById(db, keeps)).toMatchObject({
      start_local: '2026-05-02T10:00',
      start_tz: 'America/New_York',
    });
  });

  it('sends untimed items to the end of the target day and rejects a same-day move', async () => {
    await add('Hedefte', {}, day2);
    const a = await add('A');
    await moveItemToDay(db, a, day2);
    expect(await titles(day2)).toEqual(['Hedefte', 'A']);
    await expect(moveItemToDay(db, a, day2)).rejects.toBeInstanceOf(ValidationError);
  });

  it('moves to ideas keeping the times, and back onto a new date (3c)', async () => {
    await db.runAsync("UPDATE trip_days SET timezone = 'Asia/Tokyo' WHERE id = ?", day2);
    await add('Fikir 1', {}, null);
    const a = await add('Müze', { startLocal: '2026-05-01T09:30' });
    await markAllSynced();

    await moveItemToIdeas(db, a);

    expect(await getItemById(db, a)).toMatchObject({
      day_id: null,
      start_local: '2026-05-01T09:30',
      start_tz: 'Europe/Rome',
    });
    expect((await getIdeasByTripId(db, tripId)).map((i) => i.title)).toEqual(['Fikir 1', 'Müze']);
    const [entry] = await getOutboxEntries(db);
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({ day_id: null });

    // The idea's zone equals the trip zone, so it adopts the Tokyo day's zone.
    await moveItemToDay(db, a, day2);
    expect(await getItemById(db, a)).toMatchObject({
      day_id: day2,
      start_local: '2026-05-02T09:30',
      start_tz: 'Asia/Tokyo',
    });
  });
});

describe('move that would end before it starts (NIT #4)', () => {
  it('keeps the original duration instead of failing, and flags the notice', async () => {
    await db.runAsync("UPDATE trip_days SET timezone = 'Asia/Tokyo' WHERE id = ?", day2);
    // Start in New York (does not follow the day), end in Rome (follows to Tokyo): valid today,
    // but on the Tokyo day the end lands at 08:00Z, before the 14:00Z start.
    const id = await add('Uçuş', {
      startLocal: '2026-05-01T10:00',
      endLocal: '2026-05-01T17:00',
    });
    await db.runAsync("UPDATE itinerary_items SET start_tz = 'America/New_York' WHERE id = ?", id);

    const result = await moveItemToDay(db, id, day2);

    expect(result.dstAdjusted).toBe(true);
    // Original span was 1 h (14:00Z to 15:00Z); start 2026-05-02T10:00 NY = 14:00Z -> end 15:00Z.
    expect(await getItemById(db, id)).toMatchObject({
      day_id: day2,
      start_local: '2026-05-02T10:00',
      start_tz: 'America/New_York',
      end_local: '2026-05-03T00:00',
      end_tz: 'Asia/Tokyo',
    });
  });
});

describe('equal sort_key from two offline devices (SHOULD-FIX #2)', () => {
  async function tied(): Promise<{ first: string; second: string; c: string; key: string }> {
    const a = await add('A');
    const b = await add('B');
    const c = await add('C');
    const key = (await getItemById(db, a))?.sort_key as string;
    await db.runAsync('UPDATE itinerary_items SET sort_key = ? WHERE id IN (?, ?)', key, a, b);
    const [first, second] = [a, b].sort() as [string, string];
    return { first, second, c, key };
  }

  it('lists tied rows by id', async () => {
    const { first, second, c } = await tied();
    expect((await getItemsByDayId(db, day1)).map((i) => i.id)).toEqual([first, second, c]);
  });

  it('drops between two tied rows (after both) and around them with one row written', async () => {
    const { first, second, c } = await tied();
    await markAllSynced();

    // Between the tied pair: no key fits, so C lands after both; it must succeed and write once.
    await reorderItem(db, c, { afterItemId: first, beforeItemId: second });
    expect((await getItemsByDayId(db, day1)).map((i) => i.id)).toEqual([first, second, c]);
    await markAllSynced();

    // Above the tied pair, then between the tied pair and a later row.
    await reorderItem(db, c, { afterItemId: null, beforeItemId: first });
    expect((await getItemsByDayId(db, day1)).map((i) => i.id)).toEqual([c, first, second]);
    const entries = await getOutboxEntries(db);
    expect(entries).toHaveLength(1);
    expect(Object.keys(JSON.parse(entries[0]?.patch ?? '{}'))).toEqual(['sort_key']);

    await markAllSynced();
    await reorderItem(db, first, { afterItemId: second, beforeItemId: null });
    expect((await getItemsByDayId(db, day1)).map((i) => i.id)).toEqual([c, second, first]);
  });

  it('still rejects genuinely inverted neighbours', async () => {
    const a = await add('A');
    const b = await add('B');
    const c = await add('C');
    await expect(reorderItem(db, c, { afterItemId: b, beforeItemId: a })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('reorder + clear time in one write (NIT #5)', () => {
  it('writes sort_key and the times as a single outbox entry', async () => {
    const a = await add('A', { startLocal: '2026-05-01T09:00', endLocal: '2026-05-01T10:00' });
    const b = await add('B', { startLocal: '2026-05-01T11:00' });
    await markAllSynced();

    await reorderItem(db, a, { afterItemId: b, beforeItemId: null }, { clearTime: true });

    expect(await titles(day1)).toEqual(['B', 'A']);
    expect(await getItemById(db, a)).toMatchObject({
      start_local: null,
      start_tz: null,
      end_local: null,
      end_tz: null,
    });
    const entries = await getOutboxEntries(db);
    expect(entries).toHaveLength(1);
    expect(Object.keys(JSON.parse(entries[0]?.patch ?? '{}')).sort()).toEqual([
      'end_local',
      'end_tz',
      'sort_key',
      'start_local',
      'start_tz',
    ]);
  });

  it('still clears the time when the position does not change', async () => {
    const a = await add('A', { startLocal: '2026-05-01T09:00' });
    await markAllSynced();
    await reorderItem(db, a, { afterItemId: null, beforeItemId: null }, { clearTime: true });
    expect((await getItemById(db, a))?.start_local).toBeNull();
    expect(await getOutboxEntries(db)).toHaveLength(1);
  });
});

describe('items whose day was tombstoned (NIT #6)', () => {
  it('show up as ideas and are counted as ideas, without any write', async () => {
    await add('Fikir', {}, null);
    const orphan = await add('Yetim', { startLocal: '2026-05-02T10:00' }, day2);
    await markAllSynced();
    // What a pull does when the server deleted the day.
    await db.runAsync(
      "UPDATE trip_days SET deleted_at = '2026-05-01T00:00:00.000Z' WHERE id = ?",
      day2,
    );

    // Both were first in their own list, so they share a sort_key and tie-break on random ids.
    expect((await getIdeasByTripId(db, tripId)).map((i) => i.title).sort()).toEqual([
      'Fikir',
      'Yetim',
    ]);
    expect((await getItemCounts(db, tripId)).ideas).toBe(2);
    expect((await getItemCounts(db, tripId)).byDay[day2]).toBeUndefined();
    expect(await getOutboxEntries(db)).toHaveLength(0);

    // And it behaves like an idea: it can be moved to a live day using the trip zone as source.
    await moveItemToDay(db, orphan, day1);
    expect(await titles(day1)).toEqual(['Yetim']);
  });
});

describe('restoreItemPlacement (SHOULD-FIX #1)', () => {
  it('restores day, times and BOTH zones in one outbox entry', async () => {
    await db.runAsync("UPDATE trip_days SET timezone = 'Asia/Tokyo' WHERE id = ?", day2);
    const id = await add('Uçuş', { startLocal: '2026-05-01T10:00', endLocal: '2026-05-01T17:00' });
    await db.runAsync("UPDATE itinerary_items SET start_tz = 'America/New_York' WHERE id = ?", id);
    await add('Önce');
    const original = (await getItemById(db, id)) as NonNullable<
      Awaited<ReturnType<typeof getItemById>>
    >;
    const neighbours = { afterItemId: null, beforeItemId: null };
    await moveItemToDay(db, id, day2);
    await markAllSynced();

    await restoreItemPlacement(
      db,
      id,
      {
        day_id: original.day_id,
        start_local: original.start_local,
        start_tz: original.start_tz,
        end_local: original.end_local,
        end_tz: original.end_tz,
      },
      neighbours,
    );

    expect(await getItemById(db, id)).toMatchObject({
      day_id: day1,
      start_local: '2026-05-01T10:00',
      start_tz: 'America/New_York',
      end_local: '2026-05-01T17:00',
      end_tz: 'Europe/Rome',
    });
    const entries = await getOutboxEntries(db);
    expect(entries).toHaveLength(1);
    expect(Object.keys(JSON.parse(entries[0]?.patch ?? '{}')).sort()).toEqual([
      'day_id',
      'end_local',
      'end_tz',
      'sort_key',
      'start_local',
      'start_tz',
    ]);
  });
});

describe('rule 3d: a trip-date change that removes days', () => {
  it('moves the items of removed days to ideas in the same transaction', async () => {
    const keep = await add('Kalan', {}, day1);
    const x = await add('Silinen 1', { startLocal: '2026-05-03T10:00' }, day3);
    const y = await add('Silinen 2', {}, day3);
    await add('Eski fikir', {}, null);
    await markAllSynced();

    await updateTrip(db, tripId, { startDate: '2026-05-01', endDate: '2026-05-02' });

    expect((await getDaysByTripId(db, tripId)).map((d) => d.date)).toEqual([
      '2026-05-01',
      '2026-05-02',
    ]);
    expect((await getItemById(db, keep))?.day_id).toBe(day1);
    const ideas = await getIdeasByTripId(db, tripId);
    expect(ideas.map((i) => i.title)).toEqual(['Eski fikir', 'Silinen 1', 'Silinen 2']);
    // Times are kept so the item returns to a day with its time.
    expect(ideas[1]).toMatchObject({ id: x, start_local: '2026-05-03T10:00' });
    expect(ideas[2]?.id).toBe(y);

    const entries = await getOutboxEntries(db);
    const updates = entries.filter((e) => e.entity === 'itinerary_items');
    expect(updates.map((e) => `${e.op}:${e.entity_id}`)).toEqual([`update:${x}`, `update:${y}`]);
    expect(JSON.parse(updates[0]?.patch ?? '{}')).toMatchObject({ day_id: null });
    expect(JSON.parse(updates[0]?.base_snapshot ?? '{}')).toMatchObject({ day_id: day3 });
    // Items are moved before their day is tombstoned.
    const order = entries.map((e) => e.entity);
    expect(order.indexOf('itinerary_items')).toBeLessThan(order.indexOf('trip_days'));
  });
});

describe('deleteTrip', () => {
  it('tombstones items locally and queues only the trip delete', async () => {
    const a = await add('A');
    await markAllSynced();
    await deleteTrip(db, tripId);

    expect(await getItemById(db, a)).toBeNull();
    const deletes = (await getOutboxEntries(db)).filter((e) => e.op === 'delete');
    expect(deletes.map((e) => e.entity)).toEqual(['trips']);
  });
});
