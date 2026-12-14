import { initializeDatabase, SCHEMA_VERSION } from '@/features/data/schema';
import { createTestDb } from '@/test-utils/sqlite-test-db';

const T = '2026-05-01T08:00:00.000Z';
const TRIP = '0190a000-0000-7000-8000-000000000001';

async function seedV8() {
  const db = createTestDb();
  await initializeDatabase(db);
  await db.execAsync('DROP TABLE documents; PRAGMA user_version = 8;');
  await db.runAsync(
    `INSERT INTO trips (id, name, primary_timezone, created_at, updated_at)
     VALUES (?, 'Roma', 'Europe/Rome', ?, ?)`,
    TRIP,
    T,
    T,
  );
  return db;
}

const insert = (db: Awaited<ReturnType<typeof seedV8>>, cols: string, vals: string) =>
  db.runAsync(
    `INSERT INTO documents (id, trip_id, ${cols}, created_at) VALUES ('d1', '${TRIP}', ${vals}, '${T}')`,
  );

describe('SQLite V9: documents (local-only)', () => {
  it('upgrades a V8 database without touching data', async () => {
    const db = await seedV8();
    await initializeDatabase(db);
    await initializeDatabase(db);
    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(9);
    expect(await db.getFirstAsync('SELECT id FROM trips WHERE id = ?', TRIP)).not.toBeNull();
  });

  it('has no sync columns', async () => {
    const db = await seedV8();
    await initializeDatabase(db);
    const columns = (await db.getAllAsync<{ name: string }>('PRAGMA table_info(documents)')).map(
      (c) => c.name,
    );
    expect(columns).not.toContain('version');
    expect(columns).not.toContain('server_seq');
  });

  it('accepts a valid row and enforces the CHECKs', async () => {
    const db = await seedV8();
    await initializeDatabase(db);
    const ok = "'Bilet', 'd1.pdf', 'application/pdf', 1000";
    const cols = 'display_name, file_name, mime_type, size_bytes';
    await insert(db, cols, ok);
    await expect(
      db.runAsync(
        `INSERT INTO documents (id, trip_id, ${cols}, created_at) VALUES ('d2', '${TRIP}', 'x', 'd1.pdf', 'application/pdf', 5, '${T}')`,
      ),
    ).rejects.toThrow(); // file_name is unique
    await db.runAsync("DELETE FROM documents WHERE id = 'd1'");
    await expect(insert(db, cols, "'', 'a.pdf', 'application/pdf', 5")).rejects.toThrow();
    await expect(insert(db, cols, "'x', 'a.exe', 'application/x-msdownload', 5")).rejects.toThrow();
    await expect(insert(db, cols, "'x', 'a.pdf', 'application/pdf', 0")).rejects.toThrow();
    await expect(insert(db, cols, "'x', 'a.pdf', 'application/pdf', 10485761")).rejects.toThrow();
  });

  it('allows at most one link', async () => {
    const db = await seedV8();
    await initializeDatabase(db);
    await db.runAsync(
      `INSERT INTO itinerary_items (id, trip_id, kind, title, sort_key, created_at, updated_at)
       VALUES ('i1', ?, 'activity', 'K', 'a0', ?, ?)`,
      TRIP,
      T,
      T,
    );
    await db.runAsync(
      `INSERT INTO stays (id, trip_id, name, check_in_date, check_out_date, timezone, created_at, updated_at)
       VALUES ('s1', ?, 'H', '2026-05-01', '2026-05-02', 'Europe/Rome', ?, ?)`,
      TRIP,
      T,
      T,
    );
    const cols = 'display_name, file_name, mime_type, size_bytes';
    await expect(
      insert(db, `item_id, stay_id, ${cols}`, "'i1', 's1', 'x', 'a.pdf', 'application/pdf', 5"),
    ).rejects.toThrow();
    await insert(db, `item_id, ${cols}`, "'i1', 'x', 'a.pdf', 'application/pdf', 5");
  });
});
