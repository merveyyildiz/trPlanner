import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { initializeDatabase, SCHEMA_VERSION } from '@/features/data/schema';
import { createTestDb } from '@/test-utils/sqlite-test-db';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const T = '2026-05-01T08:00:00.000Z';
const TRIP = '0190a000-0000-7000-8000-000000000001';

async function seedV6() {
  const db = createTestDb();
  await initializeDatabase(db);
  await db.execAsync(
    'DROP TABLE reminders; DROP TABLE scheduled_notifications; PRAGMA user_version = 6;',
  );
  await db.runAsync(
    `INSERT INTO trips (id, name, primary_timezone, created_at, updated_at)
     VALUES (?, 'Roma', 'Europe/Rome', ?, ?)`,
    TRIP,
    T,
    T,
  );
  await db.runAsync(
    `INSERT INTO itinerary_items (id, trip_id, kind, title, sort_key, created_at, updated_at)
     VALUES ('item-1', ?, 'activity', 'Kolezyum', 'a0', ?, ?)`,
    TRIP,
    T,
    T,
  );
  await db.runAsync(
    `INSERT INTO outbox (id, mutation_id, entity, entity_id, op, patch, base_version, base_snapshot, created_at)
     VALUES ('o1', 'm1', 'itinerary_items', 'item-1', 'create', '{"title":"Kolezyum"}', 0, '{}', ?)`,
    T,
  );
  return db;
}

const insert = (db: Awaited<ReturnType<typeof seedV6>>, cols: string, vals: string) =>
  db.runAsync(
    `INSERT INTO reminders (id, trip_id, ${cols}, created_at, updated_at)
     VALUES ('r1', '${TRIP}', ${vals}, '${T}', '${T}')`,
  );

describe('SQLite V7: reminders + scheduled_notifications', () => {
  it('upgrades a V6 database without touching data or pending outbox entries', async () => {
    const db = await seedV6();
    await initializeDatabase(db);
    await initializeDatabase(db);

    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(7);
    const tables = (
      await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    ).map((row) => row.name);
    expect(tables).toEqual(expect.arrayContaining(['reminders', 'scheduled_notifications']));
    expect(await db.getAllAsync('SELECT id FROM itinerary_items')).toHaveLength(1);
    const outbox = await getOutboxEntries(db);
    expect(outbox.map((e) => e.entity_id)).toEqual(['item-1']);
    expect(outbox[0]?.patch).toBe('{"title":"Kolezyum"}');
  });

  it('mirrors the server CHECKs', async () => {
    const db = await seedV6();
    await initializeDatabase(db);
    await db.runAsync(
      `INSERT INTO stays (id, trip_id, name, timezone, check_in_date, check_out_date, created_at, updated_at)
       VALUES ('stay-1', '${TRIP}', 'Hotel', 'Europe/Rome', '2026-05-01', '2026-05-02', '${T}', '${T}')`,
    );
    await insert(db, 'item_id, anchor, offset_minutes', "'item-1', 'start', 180");
    await db.runAsync('DELETE FROM reminders');

    await expect(insert(db, 'anchor, offset_minutes', "'start', 5")).rejects.toThrow();
    await expect(
      insert(db, 'item_id, stay_id, anchor, offset_minutes', "'item-1', 'stay-1', 'start', 5"),
    ).rejects.toThrow();
    await expect(
      insert(db, 'item_id, anchor, offset_minutes', "'item-1', 'check_in', 5"),
    ).rejects.toThrow();
    await expect(
      insert(db, 'stay_id, anchor, offset_minutes', "'stay-1', 'start', 5"),
    ).rejects.toThrow();
    await expect(
      insert(db, 'item_id, anchor, offset_minutes', "'item-1', 'start', -1"),
    ).rejects.toThrow();
    await expect(
      insert(db, 'item_id, anchor, offset_minutes', "'item-1', 'start', 10081"),
    ).rejects.toThrow();
    await expect(
      insert(db, 'item_id, anchor, offset_minutes', "'missing', 'start', 5"),
    ).rejects.toThrow();
    await insert(db, 'stay_id, anchor, offset_minutes', "'stay-1', 'check_out', 10080");
  });
});
