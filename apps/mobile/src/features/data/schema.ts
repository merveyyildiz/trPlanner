import type { SQLiteDatabase } from 'expo-sqlite';

// Bump together with a new `if (version < N)` step in initializeDatabase (ADR 0006).
export const SCHEMA_VERSION = 3;

const SCHEMA_V1 = `
  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    start_date TEXT,
    end_date TEXT,
    primary_timezone TEXT NOT NULL,
    cover_url TEXT,
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK(length(name) >= 1 AND length(name) <= 200),
    CHECK(end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
  );

  CREATE TABLE IF NOT EXISTS destinations (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    name TEXT NOT NULL,
    country_code TEXT,
    timezone TEXT NOT NULL,
    lat REAL,
    lng REAL,
    sort_key TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK(length(name) >= 1 AND length(name) <= 200),
    CHECK(lat IS NULL OR (lat >= -90 AND lat <= 90)),
    CHECK(lng IS NULL OR (lng >= -180 AND lng <= 180))
  );

  CREATE TABLE IF NOT EXISTS trip_days (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    date TEXT NOT NULL,
    timezone TEXT NOT NULL,
    title TEXT,
    destination_id TEXT REFERENCES destinations(id),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS trip_days_trip_date ON trip_days(trip_id, date) WHERE deleted_at IS NULL;

  CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY NOT NULL,
    mutation_id TEXT NOT NULL UNIQUE,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL CHECK(op IN ('create', 'update', 'delete')),
    patch TEXT NOT NULL,
    base_version INTEGER NOT NULL,
    base_snapshot TEXT NOT NULL,
    created_at TEXT NOT NULL,
    retry_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
  );

  CREATE TABLE IF NOT EXISTS sync_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  INSERT OR IGNORE INTO sync_meta(key, value) VALUES ('cursor', '0');

  CREATE INDEX IF NOT EXISTS idx_trips_server_seq ON trips(server_seq);
  CREATE INDEX IF NOT EXISTS idx_destinations_trip_id ON destinations(trip_id);
  CREATE INDEX IF NOT EXISTS idx_destinations_server_seq ON destinations(server_seq);
  CREATE INDEX IF NOT EXISTS idx_trip_days_trip_id ON trip_days(trip_id);
  CREATE INDEX IF NOT EXISTS idx_trip_days_server_seq ON trip_days(server_seq);
  CREATE INDEX IF NOT EXISTS idx_outbox_entity ON outbox(entity, entity_id);
`;

const SCHEMA_V2 = `
  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    day_id TEXT NOT NULL REFERENCES trip_days(id),
    kind TEXT NOT NULL CHECK(kind IN ('meal', 'transport', 'stay', 'place', 'activity', 'note')),
    title TEXT NOT NULL,
    description TEXT,
    start_time TEXT,
    end_time TEXT,
    duration_minutes INTEGER,
    cost_amount INTEGER,
    cost_currency TEXT,
    location_name TEXT,
    lat REAL,
    lng REAL,
    tags TEXT,
    sort_key TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK(length(title) >= 1 AND length(title) <= 500),
    CHECK(lat IS NULL OR (lat >= -90 AND lat <= 90)),
    CHECK(lng IS NULL OR (lng >= -180 AND lng <= 180)),
    CHECK(cost_amount IS NULL OR cost_amount >= 0)
  );
  CREATE INDEX IF NOT EXISTS idx_items_day_id ON items(day_id);
  CREATE INDEX IF NOT EXISTS idx_items_trip_id ON items(trip_id);
  CREATE INDEX IF NOT EXISTS idx_items_server_seq ON items(server_seq);
`;

const SCHEMA_V3 = `
  CREATE TABLE IF NOT EXISTS conflicts (
    id TEXT PRIMARY KEY NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    conflict_type TEXT NOT NULL CHECK(conflict_type IN ('field', 'delete_vs_edit', 'edit_vs_delete')),
    field_name TEXT,
    my_value TEXT,
    their_value TEXT,
    base_value TEXT,
    created_at TEXT NOT NULL
  );
  -- Delete-type conflicts (field_name IS NULL) rely on the caller's transaction for uniqueness.
  CREATE UNIQUE INDEX IF NOT EXISTS conflicts_entity_field_key
    ON conflicts(entity, entity_id, field_name) WHERE field_name IS NOT NULL;
  CREATE INDEX IF NOT EXISTS conflicts_entity_idx ON conflicts(entity, entity_id);
`;

export async function initializeDatabase(db: SQLiteDatabase): Promise<void> {
  // Connection settings must be applied outside the migration transaction.
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;

  if (version > SCHEMA_VERSION) {
    // Never "fix" a newer on-device schema by deleting it; the user's unsynced edits live here.
    throw new Error('Database schema is newer than this app supports');
  }
  if (version === SCHEMA_VERSION) {
    return;
  }

  // Schema and user_version change together so a failed migration rolls back completely.
  await db.withTransactionAsync(async () => {
    if (version < 1) {
      await db.execAsync(SCHEMA_V1);
    }
    if (version < 2) {
      await db.execAsync(SCHEMA_V2);
    }
    if (version < 3) {
      await db.execAsync(SCHEMA_V3);
    }
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}
