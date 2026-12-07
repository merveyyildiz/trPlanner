import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { deleteItem, updateItem } from '@/features/itinerary/operations';
import { getItemById, getItemsByDayId } from '@/features/itinerary/repository';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { arrivalLocalFor, defaultArrivalOffset } from '../arrival';
import {
  createTransport,
  defaultTransportTitle,
  deleteTransport,
  TRANSPORT_MESSAGES,
  updateTransport,
  ValidationError,
} from '../operations';
import { getActiveTransport, getArrivalSources } from '../repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let db: SQLiteDatabase;
let tripId: string;
let day1: string;
let day2: string;

async function markAllSynced(): Promise<void> {
  await clearOutbox(db);
  for (const table of [
    'trips',
    'destinations',
    'trip_days',
    'itinerary_items',
    'transport',
    'stays',
  ]) {
    await db.runAsync(`UPDATE ${table} SET version = 1`);
  }
}

const outbox = async (): Promise<
  { entity: string; op: string; patch: Record<string, unknown> }[]
> =>
  (await getOutboxEntries(db)).map((e) => ({
    entity: e.entity,
    op: e.op,
    patch: JSON.parse(e.patch) as Record<string, unknown>,
  }));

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
  [day1, day2] = (await getDaysByTripId(db, tripId)).map((d) => d.id) as [string, string];
});

const flight = (extra: Partial<Parameters<typeof createTransport>[1]> = {}): Promise<string> =>
  createTransport(db, {
    tripId,
    mode: 'flight',
    departureDate: '2026-05-01',
    departureTime: '22:30',
    departureTz: 'Europe/Istanbul',
    arrivalOffset: 1,
    arrivalTime: '00:40',
    arrivalTz: 'Europe/Budapest',
    fromCode: 'IST',
    toCode: 'BUD',
    carrier: 'Turkish Airlines',
    number: 'TK1035',
    ...extra,
  });

describe('createTransport', () => {
  it('writes the item and its detail with two outbox entries, item first, in one transaction', async () => {
    await clearOutbox(db);
    const id = await flight();

    const entries = await outbox();
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'itinerary_items:create',
      'transport:create',
    ]);
    expect(entries[0]?.patch).toMatchObject({
      kind: 'transport',
      day_id: day1,
      title: 'Uçak · IST → BUD',
      start_local: '2026-05-01T22:30',
      start_tz: 'Europe/Istanbul',
      end_local: '2026-05-02T00:40',
      end_tz: 'Europe/Budapest',
    });
    expect(entries[1]?.patch).toMatchObject({
      trip_id: tripId,
      mode: 'flight',
      from_code: 'IST',
      number: 'TK1035',
    });
    expect(await getActiveTransport(db, id)).toMatchObject({ id, mode: 'flight', version: 0 });
    expect((await getItemById(db, id))?.kind).toBe('transport');
  });

  it('allows a westbound arrival that reads earlier locally but is later as an instant', async () => {
    const id = await flight({
      departureTz: 'Europe/London',
      departureTime: '16:00',
      arrivalTz: 'America/New_York',
      arrivalTime: '12:00',
      arrivalOffset: 0,
    });
    expect(await getItemById(db, id)).toMatchObject({
      start_local: '2026-05-01T16:00',
      end_local: '2026-05-01T12:00',
    });
  });

  it('allows an arrival the day before the departure date (date line)', async () => {
    const id = await flight({
      departureTz: 'Pacific/Auckland',
      departureDate: '2026-05-02',
      departureTime: '08:00',
      arrivalTz: 'Pacific/Honolulu',
      arrivalOffset: -1,
      arrivalTime: '20:00',
    });
    expect((await getItemById(db, id))?.end_local).toBe('2026-05-01T20:00');
  });

  it('rejects an arrival instant before the departure with the spec message, writing nothing', async () => {
    await clearOutbox(db);
    await expect(
      flight({
        departureTz: 'Europe/Budapest',
        departureTime: '10:00',
        arrivalTz: 'Europe/Istanbul',
        arrivalTime: '09:00',
        arrivalOffset: 0,
      }),
    ).rejects.toThrow(TRANSPORT_MESSAGES.arrivalBeforeDeparture);
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(await getItemsByDayId(db, day1)).toHaveLength(0);
  });

  it('rejects a departure date without a trip day', async () => {
    await expect(flight({ departureDate: '2026-06-01' })).rejects.toThrow(
      TRANSPORT_MESSAGES.noDayForDate,
    );
    await expect(flight({ departureDate: '2026-06-01' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects an arrival time without a departure time, and a bad time', async () => {
    await expect(flight({ departureTime: null })).rejects.toThrow(
      TRANSPORT_MESSAGES.arrivalNeedsDeparture,
    );
    await expect(flight({ departureTime: '25:00' })).rejects.toThrow(TRANSPORT_MESSAGES.badTime);
  });

  it('is atomic: an invalid detail leaves no item behind', async () => {
    await clearOutbox(db);
    await expect(flight({ fromCode: 'ist' })).rejects.toBeInstanceOf(ValidationError);
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(await getItemsByDayId(db, day1)).toHaveLength(0);
  });

  it('accepts a transport with no times at all (time TBD) on the departure day', async () => {
    const id = await createTransport(db, {
      tripId,
      mode: 'train',
      departureDate: '2026-05-02',
      toName: 'Firenze',
      title: 'Tren Firenze’ye',
    });
    expect(await getItemById(db, id)).toMatchObject({
      day_id: day2,
      start_local: null,
      end_local: null,
      title: 'Tren Firenze’ye',
    });
  });

  it('defaults the zones to the departure day zone', async () => {
    const id = await createTransport(db, {
      tripId,
      mode: 'bus',
      departureDate: '2026-05-01',
      departureTime: '09:00',
      arrivalTime: '11:00',
    });
    expect(await getItemById(db, id)).toMatchObject({
      start_tz: 'Europe/Rome',
      end_tz: 'Europe/Rome',
    });
  });
});

describe('updateTransport', () => {
  it('queues only the changed detail field and leaves the item alone', async () => {
    const id = await flight();
    await markAllSynced();
    await updateTransport(db, id, { seat: '14C' });
    expect(await outbox()).toEqual([{ entity: 'transport', op: 'update', patch: { seat: '14C' } }]);
    expect((await getActiveTransport(db, id))?.seat).toBe('14C');
  });

  it('sends a changed time together with its zone, keeping the arrival offset', async () => {
    const id = await flight();
    await markAllSynced();
    await updateTransport(db, id, { departureTime: '21:00' });
    const [entry] = await outbox();
    expect(entry).toMatchObject({
      entity: 'itinerary_items',
      op: 'update',
      patch: { start_local: '2026-05-01T21:00', start_tz: 'Europe/Istanbul' },
    });
    expect((await getItemById(db, id))?.end_local).toBe('2026-05-02T00:40');
  });

  it('moves the item to the new departure day, rewriting only its own sort_key', async () => {
    const id = await flight();
    await markAllSynced();
    await updateTransport(db, id, { departureDate: '2026-05-02' });
    const item = await getItemById(db, id);
    expect(item).toMatchObject({
      day_id: day2,
      start_local: '2026-05-02T22:30',
      end_local: '2026-05-03T00:40',
    });
    const entries = await outbox();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.patch).toHaveProperty('day_id', day2);
    // Only the moved item's own row is written; the detail is untouched by a day move.
    expect(entries[0]?.entity).toBe('itinerary_items');
  });

  it('rejects moving to a date without a trip day and changes nothing', async () => {
    const id = await flight();
    await markAllSynced();
    await expect(updateTransport(db, id, { departureDate: '2026-06-09' })).rejects.toThrow(
      TRANSPORT_MESSAGES.noDayForDate,
    );
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect((await getItemById(db, id))?.day_id).toBe(day1);
  });

  it('re-validates the arrival against the departure', async () => {
    const id = await flight();
    await expect(updateTransport(db, id, { arrivalOffset: -1 })).rejects.toThrow(
      TRANSPORT_MESSAGES.arrivalBeforeDeparture,
    );
  });

  it('creates the detail for a legacy transport item that has none', async () => {
    const legacy = await db.runAsync(
      `INSERT INTO itinerary_items (id, trip_id, day_id, kind, title, sort_key, created_at, updated_at)
       VALUES ('legacy', ?, ?, 'transport', 'Eski', 'a0', 'x', 'x')`,
      tripId,
      day1,
    );
    expect(legacy.changes).toBe(1);
    expect(await getActiveTransport(db, 'legacy')).toBeNull();
    await markAllSynced();
    await updateTransport(db, 'legacy', { mode: 'train', seat: '3' });
    expect(await outbox()).toEqual([
      expect.objectContaining({ entity: 'transport', op: 'create' }),
    ]);
    expect(await getActiveTransport(db, 'legacy')).toMatchObject({ mode: 'train', seat: '3' });
  });

  it('rejects a non-transport item', async () => {
    const other = await db.runAsync(
      `INSERT INTO itinerary_items (id, trip_id, day_id, kind, title, sort_key, created_at, updated_at)
       VALUES ('note', ?, ?, 'note', 'N', 'a0', 'x', 'x')`,
      tripId,
      day1,
    );
    expect(other.changes).toBe(1);
    await expect(updateTransport(db, 'note', { seat: '1' })).rejects.toThrow(
      TRANSPORT_MESSAGES.notTransport,
    );
  });
});

describe('deleting and retiring the detail', () => {
  it('delete queues only the item delete and tombstones the detail locally', async () => {
    const id = await flight();
    await markAllSynced();
    await deleteTransport(db, id);
    // The server cascades the item delete to the detail; a separate detail delete could apply
    // even when the item delete conflicts.
    expect(await outbox()).toEqual([{ entity: 'itinerary_items', op: 'delete', patch: {} }]);
    const row = await db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM transport WHERE id = ?',
      id,
    );
    expect(row?.deleted_at).not.toBeNull();
  });

  it('deleting a never-synced transport leaves nothing to push', async () => {
    const id = await flight();
    // Both creates are still queued, so the deletes cancel them out (the server never saw them).
    await deleteItem(db, id);
    expect(await getActiveTransport(db, id)).toBeNull();
    const entities = (await outbox()).map((e) => e.entity);
    expect(entities).not.toContain('transport');
    expect(entities).not.toContain('itinerary_items');
  });

  it('changing the kind away from transport hides the detail without deleting it', async () => {
    const id = await flight();
    await markAllSynced();
    await updateItem(db, id, { kind: 'activity' });
    expect(await outbox()).toEqual([
      { entity: 'itinerary_items', op: 'update', patch: { kind: 'activity' } },
    ]);
    expect(await getActiveTransport(db, id)).toBeNull();
    await updateItem(db, id, { kind: 'transport' });
    expect(await getActiveTransport(db, id)).toMatchObject({ carrier: 'Turkish Airlines' });
  });

  it('an update still saves the item when the detail is tombstoned, and reports it', async () => {
    const id = await flight();
    await markAllSynced();
    await db.runAsync('UPDATE transport SET deleted_at = ? WHERE id = ?', 'x', id);

    const result = await updateTransport(db, id, { title: 'Yeni başlık', seat: '2A' });

    expect(result).toEqual({ detailRetired: true });
    expect((await getItemById(db, id))?.title).toBe('Yeni başlık');
    expect(await outbox()).toEqual([
      { entity: 'itinerary_items', op: 'update', patch: { title: 'Yeni başlık' } },
    ]);
    expect(await updateTransport(db, id, { title: 'Bir daha' })).toEqual({ detailRetired: false });
  });

  it('readers treat a detail whose item is not a transport as inactive', async () => {
    const id = await flight();
    // As if another device changed the kind: the server leaves the detail untouched.
    await db.runAsync("UPDATE itinerary_items SET kind = 'note' WHERE id = ?", id);
    expect(await getActiveTransport(db, id)).toBeNull();
    await db.runAsync("UPDATE itinerary_items SET kind = 'transport' WHERE id = ?", id);
    expect(await getActiveTransport(db, id)).not.toBeNull();
    await db.runAsync('UPDATE itinerary_items SET deleted_at = ? WHERE id = ?', 'x', id);
    expect(await getActiveTransport(db, id)).toBeNull();
  });
});

describe('arrival sources', () => {
  it('lists transport from other days whose local arrival date is this date', async () => {
    const id = await flight();
    const sources = await getArrivalSources(db, tripId, day2, '2026-05-02');
    expect(sources.map((s) => s.item.id)).toEqual([id]);
    expect(sources[0]?.transport).toMatchObject({ from_code: 'IST' });
    expect(await getArrivalSources(db, tripId, day1, '2026-05-02')).toHaveLength(0);
    expect(await getArrivalSources(db, tripId, day2, '2026-05-03')).toHaveLength(0);
  });
});

describe('pure helpers', () => {
  it('builds the arrival local datetime from the departure date and an offset', () => {
    expect(arrivalLocalFor('2026-05-31', 1, '00:40')).toBe('2026-06-01T00:40');
    expect(arrivalLocalFor('2026-05-01', -1, '20:00')).toBe('2026-04-30T20:00');
  });

  it('picks the offset with the shortest non-negative duration', () => {
    // Istanbul 22:30 -> Budapest 00:40 is the next day locally.
    expect(
      defaultArrivalOffset('2026-05-01T22:30', 'Europe/Istanbul', '00:40', 'Europe/Budapest'),
    ).toBe(1);
    expect(
      defaultArrivalOffset('2026-05-01T10:00', 'Europe/London', '12:30', 'America/New_York'),
    ).toBe(0);
    expect(defaultArrivalOffset('2026-05-01T09:00', 'Europe/Rome', '11:00', 'Europe/Rome')).toBe(0);
  });

  it('derives a default title', () => {
    expect(defaultTransportTitle('train', { fromName: 'Roma', toName: 'Firenze' })).toBe(
      'Tren · Roma → Firenze',
    );
    expect(defaultTransportTitle('car', {})).toBe('Araba');
  });
});
