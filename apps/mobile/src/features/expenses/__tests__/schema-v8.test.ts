import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { initializeDatabase, SCHEMA_VERSION } from '@/features/data/schema';
import { createTestDb } from '@/test-utils/sqlite-test-db';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const T = '2026-05-01T08:00:00.000Z';
const TRIP = '0190a000-0000-7000-8000-000000000001';

async function seedV7() {
  const db = createTestDb();
  await initializeDatabase(db);
  await db.execAsync('DROP TABLE expenses; DROP TABLE expense_budgets; PRAGMA user_version = 7;');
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

type Db = Awaited<ReturnType<typeof seedV7>>;

const insertExpense = (db: Db, cols: string, vals: string) =>
  db.runAsync(
    `INSERT INTO expenses (id, trip_id, category, ${cols}, created_at, updated_at)
     VALUES ('e1', '${TRIP}', 'food', ${vals}, '${T}', '${T}')`,
  );

describe('SQLite V8: expenses + expense_budgets', () => {
  it('upgrades a V7 database without touching data or pending outbox entries', async () => {
    const db = await seedV7();
    await initializeDatabase(db);
    await initializeDatabase(db);

    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(8);
    const tables = (
      await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    ).map((row) => row.name);
    expect(tables).toEqual(expect.arrayContaining(['expenses', 'expense_budgets']));
    expect(await db.getAllAsync('SELECT id FROM itinerary_items')).toHaveLength(1);
    const outbox = await getOutboxEntries(db);
    expect(outbox.map((e) => e.entity_id)).toEqual(['item-1']);
    expect(outbox[0]?.patch).toBe('{"title":"Kolezyum"}');
  });

  it('mirrors the server CHECKs on expenses', async () => {
    const db = await seedV7();
    await initializeDatabase(db);
    await insertExpense(db, 'amount_minor, currency', "100, 'EUR'");
    await db.runAsync('DELETE FROM expenses');

    await expect(insertExpense(db, 'amount_minor, currency', "0, 'EUR'")).rejects.toThrow();
    await expect(insertExpense(db, 'amount_minor, currency', "-5, 'EUR'")).rejects.toThrow();
    await expect(
      insertExpense(db, 'amount_minor, currency', "10000000000001, 'EUR'"),
    ).rejects.toThrow();
    await expect(insertExpense(db, 'amount_minor, currency', "100, 'eur'")).rejects.toThrow();
    await expect(
      insertExpense(db, 'amount_minor, currency, title', "100, 'EUR', ''"),
    ).rejects.toThrow();
    await expect(
      insertExpense(db, 'amount_minor, currency, item_id', "100, 'EUR', 'missing'"),
    ).rejects.toThrow();
    await db.runAsync(
      `INSERT INTO stays (id, trip_id, name, timezone, check_in_date, check_out_date, created_at, updated_at)
       VALUES ('stay-1', '${TRIP}', 'Hotel', 'Europe/Rome', '2026-05-01', '2026-05-02', '${T}', '${T}')`,
    );
    await expect(
      insertExpense(
        db,
        'amount_minor, currency, item_id, stay_id',
        "100, 'EUR', 'item-1', 'stay-1'",
      ),
    ).rejects.toThrow();
    await insertExpense(db, 'amount_minor, currency, item_id', "10000000000000, 'EUR', 'item-1'");
  });

  it('allows two live budgets for the same key (no unique index)', async () => {
    const db = await seedV7();
    await initializeDatabase(db);
    const sql = (id: string) =>
      db.runAsync(
        `INSERT INTO expense_budgets (id, trip_id, category, currency, amount_minor, created_at, updated_at)
         VALUES ('${id}', '${TRIP}', 'food', 'EUR', 300, '${T}', '${T}')`,
      );
    await sql('b1');
    await sql('b2');
    await expect(
      db.runAsync(
        `INSERT INTO expense_budgets (id, trip_id, category, currency, amount_minor, created_at, updated_at)
         VALUES ('b3', '${TRIP}', 'nope', 'EUR', 300, '${T}', '${T}')`,
      ),
    ).rejects.toThrow();
  });
});
