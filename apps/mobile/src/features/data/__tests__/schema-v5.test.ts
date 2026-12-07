import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { initializeDatabase, SCHEMA_V1, SCHEMA_V3, SCHEMA_V4, SCHEMA_VERSION } from '../schema';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const T = '2026-05-01T08:00:00.000Z';
const TRIP = '0190a000-0000-7000-8000-000000000001';
const DAY = '0190a000-0000-7000-8000-0000000000d1';

async function tableNames(db: ReturnType<typeof createTestDb>): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  return rows.map((row) => row.name);
}

describe('SQLite V5: stays + transport', () => {
  it('upgrades a V4 database without losing data or pending outbox entries', async () => {
    const db = createTestDb();
    await db.execAsync(SCHEMA_V1);
    await db.execAsync(SCHEMA_V3);
    await db.execAsync(SCHEMA_V4);
    await db.execAsync('PRAGMA user_version = 4');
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
       VALUES ('item-1', ?, ?, 'transport', 'Uçuş', 'a0', ?, ?)`,
      TRIP,
      DAY,
      T,
      T,
    );
    await db.runAsync(
      `INSERT INTO outbox (id, mutation_id, entity, entity_id, op, patch, base_version, base_snapshot, created_at)
       VALUES ('o1', 'm1', 'itinerary_items', 'item-1', 'create', '{"title":"Uçuş"}', 0, '{}', ?)`,
      T,
    );
    expect(await tableNames(db)).not.toContain('transport');

    // Running it twice is a no-op the second time.
    await initializeDatabase(db);
    await initializeDatabase(db);

    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(5);
    expect(await tableNames(db)).toEqual(expect.arrayContaining(['transport', 'stays']));

    expect(await db.getFirstAsync('SELECT id, title FROM itinerary_items')).toEqual({
      id: 'item-1',
      title: 'Uçuş',
    });
    expect(await db.getAllAsync('SELECT id FROM trip_days')).toHaveLength(1);
    const outbox = await getOutboxEntries(db);
    expect(outbox.map((entry) => entry.entity_id)).toEqual(['item-1']);
    expect(JSON.parse(outbox[0]?.patch ?? '{}')).toEqual({ title: 'Uçuş' });

    // The legacy item has no detail; the new table accepts one with the item's id.
    await db.runAsync(
      `INSERT INTO transport (id, trip_id, mode, created_at, updated_at)
       VALUES ('item-1', ?, 'flight', ?, ?)`,
      TRIP,
      T,
      T,
    );
  });

  it('creates both tables directly on a fresh install', async () => {
    const db = createTestDb();
    await initializeDatabase(db);
    expect(await tableNames(db)).toEqual(expect.arrayContaining(['transport', 'stays']));
  });

  describe('invariants match the server', () => {
    async function seeded(): Promise<ReturnType<typeof createTestDb>> {
      const db = createTestDb();
      await initializeDatabase(db);
      await db.execAsync('PRAGMA foreign_keys = ON');
      await db.runAsync(
        `INSERT INTO trips (id, name, primary_timezone, created_at, updated_at)
         VALUES ('t', 'T', 'Europe/Rome', ?, ?)`,
        T,
        T,
      );
      await db.runAsync(
        `INSERT INTO itinerary_items (id, trip_id, kind, title, sort_key, created_at, updated_at)
         VALUES ('i', 't', 'transport', 'X', 'a0', ?, ?)`,
        T,
        T,
      );
      return db;
    }

    it('rejects bad transport rows', async () => {
      const db = await seeded();
      const insert = (cols: string, vals: string): Promise<unknown> =>
        db.runAsync(
          `INSERT INTO transport (id, trip_id, mode, created_at, updated_at${cols})
           VALUES ('i', 't', 'flight', '${T}', '${T}'${vals})`,
        );
      await expect(
        db.runAsync(
          `INSERT INTO transport (id, trip_id, mode, created_at, updated_at)
           VALUES ('i', 't', 'rocket', '${T}', '${T}')`,
        ),
      ).rejects.toThrow();
      await expect(insert(', from_code', ", 'ist'")).rejects.toThrow();
      await expect(insert(', from_code', ", 'I'")).rejects.toThrow();
      await expect(insert(', to_code', ", 'TOOLONGCODE'")).rejects.toThrow();
      await expect(insert(', seat', `, '${'x'.repeat(51)}'`)).rejects.toThrow();
      await expect(
        db.runAsync(
          `INSERT INTO transport (id, trip_id, mode, created_at, updated_at)
           VALUES ('missing-item', 't', 'flight', '${T}', '${T}')`,
        ),
      ).rejects.toThrow();
      await insert(', from_code, to_code', ", 'IST', 'BUD'");
      // 1:1: a second detail for the same item violates the primary key.
      await expect(insert('', '')).rejects.toThrow();
    });

    it('rejects bad stay rows', async () => {
      const db = await seeded();
      const insert = (overrides: string): Promise<unknown> =>
        db.runAsync(
          `INSERT INTO stays (id, trip_id, name, timezone, check_in_date, check_out_date, created_at, updated_at${overrides.split('|')[0] ?? ''})
           VALUES ('s${Math.random()}', 't', 'Hotel', 'Europe/Rome', '2026-05-01', '2026-05-03', '${T}', '${T}'${overrides.split('|')[1] ?? ''})`,
        );
      await insert('|');
      await expect(
        db.runAsync(
          `INSERT INTO stays (id, trip_id, name, timezone, check_in_date, check_out_date, created_at, updated_at)
           VALUES ('same-day', 't', 'Hotel', 'Europe/Rome', '2026-05-01', '2026-05-01', '${T}', '${T}')`,
        ),
      ).rejects.toThrow();
      await expect(insert(', cost_minor| , 100')).rejects.toThrow();
      await expect(insert(", check_in_time| , '24:00'")).rejects.toThrow();
      await expect(insert(", booking_url| , 'ftp://x'")).rejects.toThrow();
      await expect(insert(", cost_minor, cost_currency| , 100, 'eur'")).rejects.toThrow();
    });
  });
});
