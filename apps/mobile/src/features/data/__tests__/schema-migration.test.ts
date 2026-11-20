import type { SQLiteDatabase } from 'expo-sqlite';

import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';

import { initializeDatabase, SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_VERSION } from '../schema';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const T = '2026-05-01T08:00:00.000Z';

async function v3Database(): Promise<SQLiteDatabase> {
  const db = createTestDb();
  await db.execAsync(SCHEMA_V1);
  await db.execAsync(SCHEMA_V2);
  await db.execAsync(SCHEMA_V3);
  await db.execAsync('PRAGMA user_version = 3');
  await db.runAsync(
    `INSERT INTO trips (id, name, primary_timezone, created_at, updated_at)
     VALUES ('0190a000-0000-7000-8000-000000000001', 'Roma', 'Europe/Rome', ?, ?)`,
    T,
    T,
  );
  for (const [id, date, tz] of [
    ['0190a000-0000-7000-8000-0000000000d1', '2026-05-01', 'Europe/Rome'],
    ['0190a000-0000-7000-8000-0000000000d2', '2026-05-02', 'Europe/Rome'],
  ]) {
    await db.runAsync(
      `INSERT INTO trip_days (id, trip_id, date, timezone, created_at, updated_at)
       VALUES (?, '0190a000-0000-7000-8000-000000000001', ?, ?, ?, ?)`,
      id as string,
      date as string,
      tz as string,
      T,
      T,
    );
  }
  return db;
}

interface LegacyItem {
  id: string;
  day: string;
  kind: string;
  title: string;
  description?: string | null;
  start?: string | null;
  end?: string | null;
  duration?: number | null;
  cost?: number | null;
  currency?: string | null;
  location?: string | null;
  deleted?: string | null;
  key: string;
}

async function insertLegacy(db: SQLiteDatabase, item: LegacyItem): Promise<void> {
  await db.runAsync(
    `INSERT INTO items (id, trip_id, day_id, kind, title, description, start_time, end_time,
       duration_minutes, cost_amount, cost_currency, location_name, tags, sort_key,
       created_at, updated_at, deleted_at)
     VALUES (?, '0190a000-0000-7000-8000-000000000001', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '["eski"]', ?, ?, ?, ?)`,
    item.id,
    item.day,
    item.kind,
    item.title,
    item.description ?? null,
    item.start ?? null,
    item.end ?? null,
    item.duration ?? null,
    item.cost ?? null,
    item.currency ?? null,
    item.location ?? null,
    item.key,
    T,
    T,
    item.deleted ?? null,
  );
}

type Row = Record<string, unknown>;

async function migrated(db: SQLiteDatabase, id: string): Promise<Row | null> {
  return db.getFirstAsync<Row>('SELECT * FROM itinerary_items WHERE id = ?', id);
}

describe('SQLite V4: items -> itinerary_items', () => {
  it('migrates Phase 3 items, queues a create for each and drops the old table', async () => {
    const db = await v3Database();
    await insertLegacy(db, {
      id: 'timed',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'stay',
      title: 'Otel girişi',
      start: '09:30',
      end: '11:00',
      duration: 90,
      cost: 2500,
      currency: 'EUR',
      location: 'Via Roma 1',
      key: 'a0',
    });
    await insertLegacy(db, {
      id: 'untimed',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'meal',
      title: 'Akşam',
      key: 'a1',
    });
    await insertLegacy(db, {
      id: 'overnight',
      day: '0190a000-0000-7000-8000-0000000000d2',
      kind: 'activity',
      title: 'Gece turu',
      start: '23:00',
      end: '01:30',
      key: 'a0',
    });
    await insertLegacy(db, {
      id: 'free-text',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'note',
      title: 'Not',
      description: 'Müze',
      start: 'sabah',
      key: 'a2',
    });
    await insertLegacy(db, {
      id: 'half-cost',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'place',
      title: 'Pantheon',
      cost: 500,
      key: 'a3',
    });
    await insertLegacy(db, {
      id: 'deleted',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'place',
      title: 'Silinmiş',
      deleted: T,
      key: 'a4',
    });

    await initializeDatabase(db);

    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(version?.user_version).toBe(SCHEMA_VERSION);

    expect(await migrated(db, 'timed')).toMatchObject({
      trip_id: '0190a000-0000-7000-8000-000000000001',
      day_id: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'stay_event',
      title: 'Otel girişi',
      start_local: '2026-05-01T09:30',
      start_tz: 'Europe/Rome',
      end_local: '2026-05-01T11:00',
      end_tz: 'Europe/Rome',
      duration_minutes: 90,
      cost_minor: 2500,
      cost_currency: 'EUR',
      location_text: 'Via Roma 1',
      sort_key: 'a0',
      version: 0,
      server_seq: 0,
      deleted_at: null,
    });
    expect(await migrated(db, 'untimed')).toMatchObject({
      start_local: null,
      start_tz: null,
      cost_minor: null,
      cost_currency: null,
      kind: 'meal',
    });
    // An end before the start can only be on the next calendar day.
    expect(await migrated(db, 'overnight')).toMatchObject({
      start_local: '2026-05-02T23:00',
      end_local: '2026-05-03T01:30',
    });
    // Text that is not HH:mm is kept as a note instead of being thrown away.
    expect(await migrated(db, 'free-text')).toMatchObject({
      start_local: null,
      description: 'Müze\nSaat: sabah',
    });
    // Money is only kept when amount and currency are both known.
    expect(await migrated(db, 'half-cost')).toMatchObject({
      cost_minor: null,
      cost_currency: null,
      description: 'Maliyet: 500',
    });
    expect(await migrated(db, 'deleted')).toBeNull();

    const outbox = await getOutboxEntries(db);
    expect(outbox.map((e) => e.entity_id).sort()).toEqual(
      ['free-text', 'half-cost', 'overnight', 'timed', 'untimed'].sort(),
    );
    for (const entry of outbox) {
      expect(entry).toMatchObject({
        entity: 'itinerary_items',
        op: 'create',
        base_version: 0,
        base_snapshot: '{}',
      });
    }
    const timedPatch = JSON.parse(outbox.find((e) => e.entity_id === 'timed')?.patch ?? '{}');
    expect(timedPatch).toMatchObject({
      trip_id: '0190a000-0000-7000-8000-000000000001',
      kind: 'stay_event',
      start_local: '2026-05-01T09:30',
      cost_minor: 2500,
    });
    expect(timedPatch).not.toHaveProperty('tags');

    const old = await db.getFirstAsync<Row>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'items'",
    );
    expect(old).toBeNull();
  });

  it('keeps values that do not fit the new schema as notes instead of dropping them', async () => {
    const db = await v3Database();
    const longTitle = 'U'.repeat(250);
    await insertLegacy(db, {
      id: 'long',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'activity',
      title: longTitle,
      duration: 20000,
      key: 'a0',
    });
    await initializeDatabase(db);
    const row = await migrated(db, 'long');
    expect(row?.title).toBe(longTitle.slice(0, 200));
    expect(row?.duration_minutes).toBeNull();
    expect(row?.description).toBe(`Başlık: ${longTitle}\nSüre: 20000 dk`);
  });

  it('is a no-op the second time', async () => {
    const db = await v3Database();
    await insertLegacy(db, {
      id: 'one',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'note',
      title: 'Bir',
      key: 'a0',
    });
    await initializeDatabase(db);
    await initializeDatabase(db);
    expect(await getOutboxEntries(db)).toHaveLength(1);
  });

  it('moves items of a deleted day to ideas and skips items of a deleted trip', async () => {
    const db = await v3Database();
    await db.runAsync(
      "UPDATE trip_days SET deleted_at = ? WHERE id = '0190a000-0000-7000-8000-0000000000d2'",
      T,
    );
    await insertLegacy(db, {
      id: 'orphan',
      day: '0190a000-0000-7000-8000-0000000000d2',
      kind: 'note',
      title: 'Yetim',
      key: 'a0',
    });
    await initializeDatabase(db);
    expect((await migrated(db, 'orphan'))?.day_id).toBeNull();

    const gone = await v3Database();
    await insertLegacy(gone, {
      id: 'x',
      day: '0190a000-0000-7000-8000-0000000000d1',
      kind: 'note',
      title: 'X',
      key: 'a0',
    });
    await gone.runAsync(
      "UPDATE trips SET deleted_at = ? WHERE id = '0190a000-0000-7000-8000-000000000001'",
      T,
    );
    await initializeDatabase(gone);
    expect(await migrated(gone, 'x')).toBeNull();
    expect(await getOutboxEntries(gone)).toHaveLength(0);
  });

  it('creates the new table directly on a fresh install', async () => {
    const db = createTestDb();
    await initializeDatabase(db);
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('items', 'itinerary_items')",
    );
    expect(tables.map((t) => t.name)).toEqual(['itinerary_items']);
  });

  it('enforces the same invariants as the server', async () => {
    const db = createTestDb();
    await initializeDatabase(db);
    await db.runAsync(
      `INSERT INTO trips (id, name, primary_timezone, created_at, updated_at)
       VALUES ('t', 'T', 'Europe/Rome', ?, ?)`,
      T,
      T,
    );
    const insert = (cols: string, vals: string): Promise<unknown> =>
      db.runAsync(
        `INSERT INTO itinerary_items (id, trip_id, kind, title, sort_key, created_at, updated_at${cols})
         VALUES ('i', 't', 'note', 'Başlık', 'a0', '${T}', '${T}'${vals})`,
      );
    await expect(insert(', start_local', ", '2026-05-01T09:00'")).rejects.toThrow();
    await expect(insert(', cost_minor', ', 100')).rejects.toThrow();
    await expect(
      insert(', end_local, end_tz', ", '2026-05-01T09:00', 'Europe/Rome'"),
    ).rejects.toThrow();
    await expect(
      db.runAsync(
        `INSERT INTO itinerary_items (id, trip_id, kind, title, sort_key, created_at, updated_at)
         VALUES ('k', 't', 'stay', 'Eski tür', 'a0', '${T}', '${T}')`,
      ),
    ).rejects.toThrow();
  });
});
