import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { initializeDatabase, SCHEMA_VERSION } from '../schema';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const T = '2026-05-01T08:00:00.000Z';
const TRIP = '0190a000-0000-7000-8000-000000000001';
const DAY = '0190a000-0000-7000-8000-0000000000d1';

type Db = ReturnType<typeof createTestDb>;

async function seedV5(): Promise<Db> {
  const db = createTestDb();
  await initializeDatabase(db);
  // Rewind to what a V5 device looks like: the V6 tables do not exist yet.
  await db.execAsync('DROP TABLE notes; DROP TABLE meal_details; PRAGMA user_version = 5;');
  await db.runAsync(
    `INSERT INTO trips (id, name, primary_timezone, created_at, updated_at)
     VALUES (?, 'Roma', 'Europe/Rome', ?, ?)`,
    TRIP,
    T,
    T,
  );
  await db.runAsync(
    `INSERT INTO trip_days (id, trip_id, date, timezone, created_at, updated_at)
     VALUES (?, ?, '2026-05-01', 'Europe/Rome', ?, ?)`,
    DAY,
    TRIP,
    T,
    T,
  );
  await db.runAsync(
    `INSERT INTO itinerary_items (id, trip_id, day_id, kind, title, sort_key, created_at, updated_at)
     VALUES ('item-1', ?, ?, 'meal', 'Akşam yemeği', 'a0', ?, ?)`,
    TRIP,
    DAY,
    T,
    T,
  );
  await db.runAsync(
    `INSERT INTO outbox (id, mutation_id, entity, entity_id, op, patch, base_version, base_snapshot, created_at)
     VALUES ('o1', 'm1', 'itinerary_items', 'item-1', 'create', '{"title":"Akşam yemeği"}', 0, '{}', ?)`,
    T,
  );
  return db;
}

const insertNote = (db: Db, columns: string, values: string): Promise<unknown> =>
  db.runAsync(
    `INSERT INTO notes (id, trip_id, ${columns}, created_at, updated_at) VALUES ('n1', '${TRIP}', ${values}, '${T}', '${T}')`,
  );

describe('SQLite V6: meal_details + notes', () => {
  it('upgrades a V5 database without losing data or pending outbox entries', async () => {
    const db = await seedV5();

    await initializeDatabase(db);
    await initializeDatabase(db);

    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(6);
    const tables = (
      await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    ).map((row) => row.name);
    expect(tables).toEqual(expect.arrayContaining(['meal_details', 'notes']));
    expect(await db.getAllAsync('SELECT id FROM trip_days')).toHaveLength(1);
    expect((await getOutboxEntries(db)).map((entry) => entry.entity_id)).toEqual(['item-1']);

    // The legacy meal item has no detail; the new table accepts one with the item's id.
    await db.runAsync(
      `INSERT INTO meal_details (id, trip_id, meal_type, party_size, created_at, updated_at)
       VALUES ('item-1', ?, 'dinner', 4, ?, ?)`,
      TRIP,
      T,
      T,
    );
    expect(await db.getFirstAsync('SELECT meal_type, party_size FROM meal_details')).toEqual({
      meal_type: 'dinner',
      party_size: 4,
    });
  });

  it('enforces the meal detail checks and the 1:1 key', async () => {
    const db = await seedV5();
    await initializeDatabase(db);
    const insert = (columns: string, values: string): Promise<unknown> =>
      db.runAsync(
        `INSERT INTO meal_details (id, trip_id, ${columns}, created_at, updated_at)
         VALUES ('item-1', '${TRIP}', ${values}, '${T}', '${T}')`,
      );

    await expect(insert('meal_type', "'midnight'")).rejects.toThrow();
    await expect(insert('party_size', '0')).rejects.toThrow();
    await expect(insert('party_size', '31')).rejects.toThrow();
    await expect(insert('website', "'ftp://x.test'")).rejects.toThrow();
    await insert('website', "'https://x.test'");
    await expect(insert('website', "'https://y.test'")).rejects.toThrow();
    await expect(
      db.runAsync(
        `INSERT INTO meal_details (id, trip_id, created_at, updated_at) VALUES ('nope', ?, ?, ?)`,
        TRIP,
        T,
        T,
      ),
    ).rejects.toThrow();
  });

  it('enforces the note checks: one target at most, body length, boolean pinned', async () => {
    const db = await seedV5();
    await initializeDatabase(db);

    await insertNote(db, 'body', "'trip level'");
    await db.runAsync("DELETE FROM notes WHERE id = 'n1'");
    await insertNote(db, 'body, day_id', `'on a day', '${DAY}'`);
    await db.runAsync("DELETE FROM notes WHERE id = 'n1'");
    await expect(
      insertNote(db, 'body, day_id, item_id', `'two', '${DAY}', 'item-1'`),
    ).rejects.toThrow();
    await expect(insertNote(db, 'body', "''")).rejects.toThrow();
    await expect(insertNote(db, 'body', `'${'x'.repeat(10_001)}'`)).rejects.toThrow();
    await expect(insertNote(db, 'body, pinned', "'x', 2")).rejects.toThrow();
    await expect(insertNote(db, 'body, item_id', "'x', 'missing'")).rejects.toThrow();
  });
});
