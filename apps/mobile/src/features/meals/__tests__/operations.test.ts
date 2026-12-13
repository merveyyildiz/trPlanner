import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createItem, deleteItem, updateItem } from '@/features/itinerary/operations';
import { getItemById } from '@/features/itinerary/repository';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { createMeal, deleteMeal, MEAL_MESSAGES, updateMeal, ValidationError } from '../operations';
import { getActiveMealDetail, getActiveMealDetailsByDayId, getLiveMealRow } from '../repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let db: SQLiteDatabase;
let tripId: string;
let dayId: string;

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
  for (const table of ['trips', 'destinations', 'trip_days', 'itinerary_items', 'meal_details']) {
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
  dayId = (await getDaysByTripId(db, tripId))[0]?.id ?? '';
  await clearOutbox(db);
});

describe('createMeal', () => {
  it('writes the item and its detail with two outbox entries, item first', async () => {
    const id = await createMeal(db, {
      tripId,
      dayId,
      title: 'Trattoria',
      startLocal: '2026-05-01T20:00',
      mealType: 'dinner',
      partySize: 4,
      website: 'https://trattoria.example',
      costMinor: 12000,
      costCurrency: 'EUR',
    });

    expect(await getItemById(db, id)).toMatchObject({
      kind: 'meal',
      title: 'Trattoria',
      start_local: '2026-05-01T20:00',
      start_tz: 'Europe/Rome',
      cost_minor: 12000,
    });
    expect(await getActiveMealDetail(db, id)).toMatchObject({
      id,
      trip_id: tripId,
      meal_type: 'dinner',
      party_size: 4,
      website: 'https://trattoria.example',
      version: 0,
    });
    const entries = await outbox();
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'itinerary_items:create',
      'meal_details:create',
    ]);
    expect(entries[1]?.patch).toEqual({
      trip_id: tripId,
      meal_type: 'dinner',
      party_size: 4,
      website: 'https://trattoria.example',
    });
    expect(entries[0]?.patch).not.toHaveProperty('meal_type');
  });

  it('creates an empty detail when no meal field is given, and works as an idea', async () => {
    const id = await createMeal(db, { tripId, dayId: null, title: 'Bir yerde yemek' });
    expect(await getActiveMealDetail(db, id)).toMatchObject({
      meal_type: null,
      party_size: null,
      website: null,
    });
    expect((await getItemById(db, id))?.day_id).toBeNull();
  });

  it('is atomic: an invalid detail leaves neither row nor outbox entry', async () => {
    await expect(
      createMeal(db, { tripId, dayId, title: 'X', partySize: 31 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createMeal(db, { tripId, dayId, title: 'X', website: 'ftp://nope' }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await db.getAllAsync('SELECT id FROM itinerary_items')).toHaveLength(0);
    expect(await db.getAllAsync('SELECT id FROM meal_details')).toHaveLength(0);
    expect(await outbox()).toHaveLength(0);
  });

  it('rolls back the item when the detail insert fails', async () => {
    await db.execAsync('DROP TABLE meal_details');
    await expect(createMeal(db, { tripId, dayId, title: 'X' })).rejects.toThrow();
    expect(await db.getAllAsync('SELECT id FROM itinerary_items')).toHaveLength(0);
    expect(await outbox()).toHaveLength(0);
  });
});

describe('updateMeal', () => {
  it('queues item and detail edits separately, only the changed fields', async () => {
    const id = await createMeal(db, {
      tripId,
      dayId,
      title: 'Trattoria',
      mealType: 'lunch',
      partySize: 2,
    });
    await markAllSynced();

    const result = await updateMeal(db, id, { title: 'Osteria', partySize: 3 });

    expect(result.detailRetired).toBe(false);
    expect(await outbox()).toEqual([
      { entity: 'itinerary_items', op: 'update', patch: { title: 'Osteria' } },
      { entity: 'meal_details', op: 'update', patch: { party_size: 3 } },
    ]);
    const [, detailEntry] = await getOutboxEntries(db);
    expect(detailEntry).toMatchObject({ base_version: 1 });
    expect(JSON.parse(detailEntry?.base_snapshot ?? '{}')).toEqual({ party_size: 2 });
  });

  it('can clear a detail field with null', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T', website: 'https://a.example' });
    await markAllSynced();
    await updateMeal(db, id, { website: null });
    expect(await outbox()).toEqual([
      { entity: 'meal_details', op: 'update', patch: { website: null } },
    ]);
    expect((await getActiveMealDetail(db, id))?.website).toBeNull();
  });

  it('writes nothing when nothing changed', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T', mealType: 'brunch' });
    await markAllSynced();
    await updateMeal(db, id, { mealType: 'brunch', title: 'T' });
    expect(await outbox()).toHaveLength(0);
  });

  it('validates before writing anything (item edit rolls back with a bad detail)', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T' });
    await markAllSynced();
    await expect(updateMeal(db, id, { title: 'Yeni', partySize: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect((await getItemById(db, id))?.title).toBe('T');
    expect(await outbox()).toHaveLength(0);
  });

  it('creates the detail for a meal item that has none (made before 7b)', async () => {
    const id = await createItem(db, { tripId, dayId, kind: 'meal', title: 'Eski öğün' });
    await markAllSynced();
    expect(await getActiveMealDetail(db, id)).toBeNull();

    await updateMeal(db, id, { mealType: 'coffee' });
    expect(await outbox()).toEqual([
      {
        entity: 'meal_details',
        op: 'create',
        patch: { trip_id: tripId, meal_type: 'coffee', party_size: null, website: null },
      },
    ]);
  });

  it('leaves a detail-less item alone when no detail field is set', async () => {
    const id = await createItem(db, { tripId, dayId, kind: 'meal', title: 'Eski öğün' });
    await markAllSynced();
    await updateMeal(db, id, { title: 'Yeni ad' });
    expect((await outbox()).map((e) => e.entity)).toEqual(['itinerary_items']);
  });

  it('converts an activity into a meal with its detail in one transaction', async () => {
    const id = await createItem(db, { tripId, dayId, kind: 'activity', title: 'Gezi' });
    await markAllSynced();
    await updateMeal(db, id, { mealType: 'snack' });
    expect((await getItemById(db, id))?.kind).toBe('meal');
    expect((await outbox()).map((e) => `${e.entity}:${e.op}`)).toEqual([
      'itinerary_items:update',
      'meal_details:create',
    ]);
  });

  it('refuses a transport item', async () => {
    const id = await createItem(db, { tripId, dayId, kind: 'transport', title: 'Uçak' });
    await expect(updateMeal(db, id, { mealType: 'lunch' })).rejects.toThrow(MEAL_MESSAGES.notMeal);
  });

  it('keeps the item editable when the detail is tombstoned and says so', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T', mealType: 'lunch' });
    await markAllSynced();
    await db.runAsync('UPDATE meal_details SET deleted_at = ? WHERE id = ?', 'x', id);

    const result = await updateMeal(db, id, { title: 'Yeni', mealType: 'dinner' });

    expect(result.detailRetired).toBe(true);
    expect((await getItemById(db, id))?.title).toBe('Yeni');
    expect((await outbox()).map((e) => e.entity)).toEqual(['itinerary_items']);
  });
});

describe('kind change away from meal', () => {
  it('hides the detail through the ACTIVE join but writes and queues nothing for it', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T', mealType: 'lunch' });
    await markAllSynced();

    await updateItem(db, id, { kind: 'activity' });

    // No separate detail delete: it could apply while the kind change conflicts (ADR 0018).
    expect((await outbox()).map((e) => e.entity)).toEqual(['itinerary_items']);
    expect(await getActiveMealDetail(db, id)).toBeNull();
    expect(await getLiveMealRow(db, id)).not.toBeNull();

    await updateItem(db, id, { kind: 'meal' });
    expect(await getActiveMealDetail(db, id)).toMatchObject({ meal_type: 'lunch' });
  });
});

describe('deleting a meal', () => {
  it('tombstones the detail locally and queues only the item delete', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T', mealType: 'lunch' });
    await markAllSynced();

    await deleteMeal(db, id);

    expect((await outbox()).map((e) => `${e.entity}:${e.op}`)).toEqual(['itinerary_items:delete']);
    expect(await getLiveMealRow(db, id)).toBeNull();
    expect(await getActiveMealDetail(db, id)).toBeNull();
  });

  it('a never-synced meal leaves nothing in the outbox', async () => {
    const id = await createMeal(db, { tripId, dayId, title: 'T', mealType: 'lunch' });
    await deleteItem(db, id);
    expect(await outbox()).toHaveLength(0);
    expect(await getLiveMealRow(db, id)).toBeNull();
  });

  it('reads one day in a single query and ignores other days and deleted items', async () => {
    const a = await createMeal(db, { tripId, dayId, title: 'A', mealType: 'breakfast' });
    const b = await createMeal(db, { tripId, dayId, title: 'B', mealType: 'dinner' });
    await createMeal(db, { tripId, dayId: null, title: 'Idea', mealType: 'lunch' });
    await deleteMeal(db, b);
    expect((await getActiveMealDetailsByDayId(db, dayId)).map((d) => d.id)).toEqual([a]);
  });
});
