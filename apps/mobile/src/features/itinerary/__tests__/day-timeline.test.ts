import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createStay } from '@/features/stays/operations';
import { createTransport } from '@/features/transport/operations';
import { getOutboxEntries, clearOutbox } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { loadDayTimeline, storedNeighboursOf, type DayRow } from '../day-timeline';
import { createItem } from '../operations';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let db: SQLiteDatabase;
let tripId: string;
let days: string[];

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  tripId = await createTrip(db, {
    name: 'Budapeşte',
    startDate: '2026-05-01',
    endDate: '2026-05-05',
    primaryTimezone: 'Europe/Budapest',
    destination: { name: 'Budapeşte', countryCode: 'HU', timezone: 'Europe/Budapest' },
  });
  days = (await getDaysByTripId(db, tripId)).map((d) => d.id);
});

const labels = (rows: readonly DayRow[]): string[] =>
  rows.map((row) => (row.kind === 'stored' ? `item:${row.item.title}` : row.row.rowId));

describe('loadDayTimeline', () => {
  it('returns stored items in sort_key order with arrival rows from other days', async () => {
    const flightId = await createTransport(db, {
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
    });
    await createItem(db, {
      tripId,
      dayId: days[1] ?? '',
      kind: 'activity',
      title: 'Gece yarısı sonrası',
      startLocal: '2026-05-02T09:00',
    });
    await createItem(db, { tripId, dayId: days[1] ?? '', kind: 'note', title: 'Saatsiz' });

    const day2 = await loadDayTimeline(db, days[1] ?? '');
    expect(labels(day2.rows)).toEqual([
      `arrival:${flightId}`,
      'item:Gece yarısı sonrası',
      'item:Saatsiz',
    ]);
    const arrival = day2.rows[0];
    expect(
      arrival?.kind === 'derived' && arrival.row.kind === 'arrival' && arrival.row.dayOffset,
    ).toBe(1);

    // The departure day has the stored flight and no arrival row.
    const day1 = await loadDayTimeline(db, days[0] ?? '');
    expect(day1.rows.map((r) => r.kind)).toEqual(['stored']);
    expect(day1.transportByItemId[flightId]).toMatchObject({ from_code: 'IST' });
  });

  it('adds check-out first, check-in last and a staying band on the days between', async () => {
    const stayA = await createStay(db, {
      tripId,
      name: 'Hotel A',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
    });
    const stayB = await createStay(db, {
      tripId,
      name: 'Hotel B',
      checkInDate: '2026-05-03',
      checkOutDate: '2026-05-05',
    });
    await createItem(db, { tripId, dayId: days[2] ?? '', kind: 'place', title: 'Müze' });

    const day3 = await loadDayTimeline(db, days[2] ?? '');
    expect(labels(day3.rows)).toEqual([`check_out:${stayA}`, 'item:Müze', `check_in:${stayB}`]);
    expect(day3.bands).toEqual([]);

    const day2 = await loadDayTimeline(db, days[1] ?? '');
    expect(day2.rows).toEqual([]);
    expect(day2.bands).toEqual([
      { kind: 'staying', stayId: stayA, name: 'Hotel A', night: 2, nights: 2 },
    ]);
  });

  it('never writes anything: no rows, no outbox entries', async () => {
    await createStay(db, {
      tripId,
      name: 'Hotel A',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
    });
    await clearOutbox(db);
    const before = await db.getAllAsync('SELECT * FROM itinerary_items');
    await loadDayTimeline(db, days[0] ?? '');
    await loadDayTimeline(db, days[2] ?? '');
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect(await db.getAllAsync('SELECT * FROM itinerary_items')).toEqual(before);
  });

  it('ignores a tombstoned stay and a day that does not exist', async () => {
    const stay = await createStay(db, {
      tripId,
      name: 'Hotel A',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
    });
    await db.runAsync('UPDATE stays SET deleted_at = ? WHERE id = ?', 'x', stay);
    expect((await loadDayTimeline(db, days[0] ?? '')).rows).toEqual([]);
    expect((await loadDayTimeline(db, 'nope')).day).toBeNull();
  });
});

describe('storedNeighboursOf', () => {
  it('skips derived rows so reorder neighbours are always real items', async () => {
    await createStay(db, {
      tripId,
      name: 'Hotel A',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
    });
    const a = await createItem(db, { tripId, dayId: days[0] ?? '', kind: 'place', title: 'A' });
    const b = await createItem(db, { tripId, dayId: days[0] ?? '', kind: 'place', title: 'B' });
    const c = await createItem(db, { tripId, dayId: days[0] ?? '', kind: 'place', title: 'C' });

    const { rows } = await loadDayTimeline(db, days[0] ?? '');
    // The untimed check-in sits at the very end, after C.
    expect(rows.at(-1)?.kind).toBe('derived');
    expect(rows.map((r) => r.kind)).toEqual(['stored', 'stored', 'stored', 'derived']);
    expect(storedNeighboursOf(rows, c)).toEqual({ afterItemId: b, beforeItemId: null });
    expect(storedNeighboursOf(rows, b)).toEqual({ afterItemId: a, beforeItemId: c });
  });

  it('skips a derived row sitting between two stored items', async () => {
    await createStay(db, {
      tripId,
      name: 'Hotel A',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
      checkInTime: '12:00',
    });
    const early = await createItem(db, {
      tripId,
      dayId: days[0] ?? '',
      kind: 'place',
      title: 'Erken',
      startLocal: '2026-05-01T09:00',
    });
    const late = await createItem(db, {
      tripId,
      dayId: days[0] ?? '',
      kind: 'place',
      title: 'Geç',
      startLocal: '2026-05-01T18:00',
    });
    const { rows } = await loadDayTimeline(db, days[0] ?? '');
    expect(rows.map((r) => r.kind)).toEqual(['stored', 'derived', 'stored']);
    expect(storedNeighboursOf(rows, early)).toEqual({ afterItemId: null, beforeItemId: late });
    expect(storedNeighboursOf(rows, late)).toEqual({ afterItemId: early, beforeItemId: null });
  });
});
