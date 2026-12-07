import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip, deleteTrip } from '@/features/trips/trip-operations';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { createStay, deleteStay, STAY_MESSAGES, updateStay, ValidationError } from '../operations';
import { getStayById, getStaysByTripId } from '../repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let db: SQLiteDatabase;
let tripId: string;

const outbox = async (): Promise<
  { entity: string; op: string; patch: Record<string, unknown> }[]
> =>
  (await getOutboxEntries(db)).map((e) => ({
    entity: e.entity,
    op: e.op,
    patch: JSON.parse(e.patch) as Record<string, unknown>,
  }));

async function markSynced(): Promise<void> {
  await clearOutbox(db);
  for (const table of ['trips', 'destinations', 'trip_days', 'stays']) {
    await db.runAsync(`UPDATE ${table} SET version = 1`);
  }
}

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  tripId = await createTrip(db, {
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-05',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
});

const hotel = (extra: Partial<Parameters<typeof createStay>[1]> = {}): Promise<string> =>
  createStay(db, {
    tripId,
    name: '  Hotel Astoria ',
    checkInDate: '2026-05-01',
    checkOutDate: '2026-05-04',
    ...extra,
  });

describe('createStay', () => {
  it('stores only the stay, with the day zone and a create entry', async () => {
    await clearOutbox(db);
    const id = await hotel({ checkInTime: '14:00', costMinor: 45000, costCurrency: 'EUR' });
    expect(await getStayById(db, id)).toMatchObject({
      name: 'Hotel Astoria',
      timezone: 'Europe/Rome',
      check_in_time: '14:00',
      cost_minor: 45000,
      version: 0,
    });
    expect(await outbox()).toEqual([
      expect.objectContaining({
        entity: 'stays',
        op: 'create',
        patch: expect.objectContaining({ trip_id: tripId, name: 'Hotel Astoria' }),
      }),
    ]);
    // No stay_event items are ever written.
    expect(await db.getAllAsync('SELECT id FROM itinerary_items')).toHaveLength(0);
  });

  it('requires check-out after check-in', async () => {
    await expect(hotel({ checkOutDate: '2026-05-01' })).rejects.toBeInstanceOf(ValidationError);
    await expect(
      hotel({ checkInDate: '2026-05-03', checkOutDate: '2026-05-02' }),
    ).rejects.toThrow();
  });

  it('keeps stays within the trip dates', async () => {
    await expect(hotel({ checkInDate: '2026-04-30' })).rejects.toThrow(STAY_MESSAGES.outsideTrip);
    await expect(hotel({ checkOutDate: '2026-05-06' })).rejects.toThrow(STAY_MESSAGES.outsideTrip);
    await expect(hotel({ checkOutDate: '2026-05-05' })).resolves.toBeTruthy();
  });

  it('requires the cost pair together', async () => {
    await expect(hotel({ costMinor: 100 })).rejects.toBeInstanceOf(ValidationError);
    await expect(hotel({ costCurrency: 'EUR' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('is not limited by dates for an undated trip', async () => {
    const open = await createTrip(db, { name: 'Açık', primaryTimezone: 'Europe/Paris' });
    const id = await createStay(db, {
      tripId: open,
      name: 'Otel',
      checkInDate: '2030-01-01',
      checkOutDate: '2030-01-02',
    });
    expect((await getStayById(db, id))?.timezone).toBe('Europe/Paris');
  });
});

describe('updateStay', () => {
  it('queues only the changed fields', async () => {
    const id = await hotel();
    await markSynced();
    await updateStay(db, id, { address: 'Via Roma 1', checkInTime: '15:00' });
    expect(await outbox()).toEqual([
      {
        entity: 'stays',
        op: 'update',
        patch: { address: 'Via Roma 1', check_in_time: '15:00' },
      },
    ]);
  });

  it('sends the cost pair together and clears it together', async () => {
    const id = await hotel({ costMinor: 100, costCurrency: 'EUR' });
    await markSynced();
    await updateStay(db, id, { costMinor: 200 });
    expect((await outbox())[0]?.patch).toEqual({ cost_minor: 200, cost_currency: 'EUR' });
    await clearOutbox(db);
    await updateStay(db, id, { costMinor: null, costCurrency: null });
    expect((await outbox())[0]?.patch).toEqual({ cost_minor: null, cost_currency: null });
  });

  it('validates the merged dates and the trip window, writing nothing on failure', async () => {
    const id = await hotel();
    await markSynced();
    await expect(updateStay(db, id, { checkOutDate: '2026-05-01' })).rejects.toThrow();
    await expect(updateStay(db, id, { checkOutDate: '2026-05-09' })).rejects.toThrow(
      STAY_MESSAGES.outsideTrip,
    );
    expect(await getOutboxEntries(db)).toHaveLength(0);
    expect((await getStayById(db, id))?.check_out_date).toBe('2026-05-04');
  });

  it('does nothing when nothing changed', async () => {
    const id = await hotel();
    await markSynced();
    await updateStay(db, id, { checkOutDate: '2026-05-04' });
    expect(await getOutboxEntries(db)).toHaveLength(0);
  });

  it('recomputes a default zone when the check-in moves to a day in another zone', async () => {
    await db.runAsync(
      "UPDATE trip_days SET timezone = 'Europe/Istanbul' WHERE trip_id = ? AND date = '2026-05-03'",
      tripId,
    );
    const id = await hotel();
    await markSynced();
    await updateStay(db, id, { checkInDate: '2026-05-03' });
    expect(await getStayById(db, id)).toMatchObject({ timezone: 'Europe/Istanbul' });
    expect((await outbox())[0]?.patch).toEqual({
      check_in_date: '2026-05-03',
      timezone: 'Europe/Istanbul',
    });
  });

  it('keeps a zone that was not the old default', async () => {
    await db.runAsync(
      "UPDATE trip_days SET timezone = 'Europe/Istanbul' WHERE trip_id = ? AND date = '2026-05-03'",
      tripId,
    );
    const id = await hotel();
    await db.runAsync("UPDATE stays SET timezone = 'Europe/Athens' WHERE id = ?", id);
    await markSynced();
    await updateStay(db, id, { checkInDate: '2026-05-03' });
    expect((await getStayById(db, id))?.timezone).toBe('Europe/Athens');
    expect((await outbox())[0]?.patch).toEqual({ check_in_date: '2026-05-03' });
  });
});

describe('deleteStay and trip delete', () => {
  it('tombstones the stay and queues a delete', async () => {
    const id = await hotel();
    await markSynced();
    await deleteStay(db, id);
    expect(await getStaysByTripId(db, tripId)).toHaveLength(0);
    expect(await outbox()).toEqual([{ entity: 'stays', op: 'delete', patch: {} }]);
  });

  it('a trip delete queues stay tombstones before the trip', async () => {
    const id = await hotel();
    await markSynced();
    await deleteTrip(db, tripId);
    const entries = await outbox();
    const stayIndex = entries.findIndex((e) => e.entity === 'stays');
    const tripIndex = entries.findIndex((e) => e.entity === 'trips');
    expect(stayIndex).toBeGreaterThanOrEqual(0);
    expect(stayIndex).toBeLessThan(tripIndex);
    const row = await db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM stays WHERE id = ?',
      id,
    );
    expect(row?.deleted_at).not.toBeNull();
  });
});
