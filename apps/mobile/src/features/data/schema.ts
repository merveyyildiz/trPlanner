import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateLegacyItems } from './migrations/items-to-itinerary';

// SCHEMA_V1..V4 are exported only so upgrade tests can build a legacy database.
// Bump together with a new `if (version < N)` step in initializeDatabase (ADR 0006).
export const SCHEMA_VERSION = 9;

export const SCHEMA_V1 = `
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

export const SCHEMA_V2 = `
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

export const SCHEMA_V3 = `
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

// ADR 0012. Mirrors PostgreSQL `itinerary_items` without user_id (one signed-in user per local
// DB) plus the same CHECK constraints, so a bad write fails locally instead of at push time.
export const SCHEMA_V4 = `
  CREATE TABLE IF NOT EXISTS itinerary_items (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    day_id TEXT REFERENCES trip_days(id),
    kind TEXT NOT NULL CHECK(kind IN ('activity', 'note', 'place', 'meal', 'transport', 'stay_event')),
    title TEXT NOT NULL CHECK(length(title) >= 1 AND length(title) <= 200),
    description TEXT CHECK(description IS NULL OR length(description) <= 5000),
    start_local TEXT CHECK(start_local IS NULL OR start_local GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]'),
    start_tz TEXT,
    end_local TEXT CHECK(end_local IS NULL OR end_local GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]'),
    end_tz TEXT,
    duration_minutes INTEGER CHECK(duration_minutes IS NULL OR (duration_minutes >= 1 AND duration_minutes <= 10080)),
    location_text TEXT CHECK(location_text IS NULL OR length(location_text) <= 500),
    cost_minor INTEGER CHECK(cost_minor IS NULL OR cost_minor >= 0),
    cost_currency TEXT CHECK(cost_currency IS NULL OR cost_currency GLOB '[A-Z][A-Z][A-Z]'),
    booking_ref TEXT CHECK(booking_ref IS NULL OR length(booking_ref) <= 100),
    booking_url TEXT CHECK(booking_url IS NULL OR (length(booking_url) <= 2000 AND (booking_url LIKE 'http://%' OR booking_url LIKE 'https://%'))),
    sort_key TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK((start_local IS NULL) = (start_tz IS NULL)),
    CHECK((end_local IS NULL) = (end_tz IS NULL)),
    CHECK(end_local IS NULL OR start_local IS NOT NULL),
    CHECK((cost_minor IS NULL) = (cost_currency IS NULL))
  );
  CREATE INDEX IF NOT EXISTS itinerary_items_server_seq_idx ON itinerary_items(server_seq);
  CREATE INDEX IF NOT EXISTS itinerary_items_trip_id_idx ON itinerary_items(trip_id);
  CREATE INDEX IF NOT EXISTS itinerary_items_day_id_sort_key_idx
    ON itinerary_items(day_id, sort_key) WHERE deleted_at IS NULL;
  CREATE INDEX IF NOT EXISTS itinerary_items_ideas_idx
    ON itinerary_items(trip_id, sort_key) WHERE day_id IS NULL AND deleted_at IS NULL;
`;

const TIME_GLOB = "'[0-2][0-9]:[0-5][0-9]'";
const DATE_GLOB = "'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'";
// 2-8 characters, uppercase letters and digits only (GLOB has no quantifiers).
const codeCheck = (column: string): string =>
  `CHECK(${column} IS NULL OR (length(${column}) BETWEEN 2 AND 8 AND ${column} NOT GLOB '*[^A-Z0-9]*'))`;
const maxLength = (column: string, max: number): string =>
  `CHECK(${column} IS NULL OR length(${column}) <= ${max})`;

// ADR 0018. Mirrors PostgreSQL `stays` and `transport` without user_id, with the same CHECKs.
// `transport.id` IS the itinerary item's id (1:1 detail), so the primary key enforces 1:1.
const SCHEMA_V5 = `
  CREATE TABLE IF NOT EXISTS stays (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    name TEXT NOT NULL CHECK(length(name) >= 1 AND length(name) <= 200),
    address TEXT ${maxLength('address', 500)},
    timezone TEXT NOT NULL,
    check_in_date TEXT NOT NULL CHECK(check_in_date GLOB ${DATE_GLOB}),
    check_in_time TEXT CHECK(check_in_time IS NULL OR (check_in_time GLOB ${TIME_GLOB} AND check_in_time <= '23:59')),
    check_out_date TEXT NOT NULL CHECK(check_out_date GLOB ${DATE_GLOB}),
    check_out_time TEXT CHECK(check_out_time IS NULL OR (check_out_time GLOB ${TIME_GLOB} AND check_out_time <= '23:59')),
    booking_ref TEXT ${maxLength('booking_ref', 100)},
    booking_url TEXT CHECK(booking_url IS NULL OR (length(booking_url) <= 2000 AND (booking_url LIKE 'http://%' OR booking_url LIKE 'https://%'))),
    cost_minor INTEGER CHECK(cost_minor IS NULL OR cost_minor >= 0),
    cost_currency TEXT CHECK(cost_currency IS NULL OR cost_currency GLOB '[A-Z][A-Z][A-Z]'),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK(check_out_date > check_in_date),
    CHECK((cost_minor IS NULL) = (cost_currency IS NULL))
  );
  CREATE INDEX IF NOT EXISTS stays_server_seq_idx ON stays(server_seq);
  CREATE INDEX IF NOT EXISTS stays_trip_id_idx ON stays(trip_id);
  CREATE INDEX IF NOT EXISTS stays_trip_id_check_in_date_idx
    ON stays(trip_id, check_in_date) WHERE deleted_at IS NULL;

  CREATE TABLE IF NOT EXISTS transport (
    id TEXT PRIMARY KEY NOT NULL REFERENCES itinerary_items(id),
    trip_id TEXT NOT NULL REFERENCES trips(id),
    mode TEXT NOT NULL CHECK(mode IN ('flight', 'train', 'bus', 'ferry', 'car', 'other')),
    carrier TEXT ${maxLength('carrier', 100)},
    number TEXT ${maxLength('number', 50)},
    from_name TEXT ${maxLength('from_name', 200)},
    to_name TEXT ${maxLength('to_name', 200)},
    from_code TEXT ${codeCheck('from_code')},
    to_code TEXT ${codeCheck('to_code')},
    terminal TEXT ${maxLength('terminal', 50)},
    gate TEXT ${maxLength('gate', 50)},
    platform TEXT ${maxLength('platform', 50)},
    coach TEXT ${maxLength('coach', 50)},
    seat TEXT ${maxLength('seat', 50)},
    travel_class TEXT ${maxLength('travel_class', 50)},
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS transport_server_seq_idx ON transport(server_seq);
  CREATE INDEX IF NOT EXISTS transport_trip_id_idx ON transport(trip_id);
`;

// ADR 0017/0018. Mirrors PostgreSQL `meal_details` and `notes` without user_id. `meal_details.id` IS
// the itinerary item's id (1:1). `pinned` is INTEGER 0/1 (SQLite has no boolean); repositories map it.
// Targets are real foreign keys with an "at most one target" CHECK; no target = trip-level note.
export const SCHEMA_V6 = `
  CREATE TABLE IF NOT EXISTS meal_details (
    id TEXT PRIMARY KEY NOT NULL REFERENCES itinerary_items(id),
    trip_id TEXT NOT NULL REFERENCES trips(id),
    meal_type TEXT CHECK(meal_type IS NULL OR meal_type IN ('breakfast', 'brunch', 'lunch', 'dinner', 'coffee', 'snack', 'drinks')),
    party_size INTEGER CHECK(party_size IS NULL OR (party_size >= 1 AND party_size <= 30)),
    website TEXT CHECK(website IS NULL OR (length(website) <= 2000 AND (website LIKE 'http://%' OR website LIKE 'https://%'))),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS meal_details_server_seq_idx ON meal_details(server_seq);
  CREATE INDEX IF NOT EXISTS meal_details_trip_id_idx ON meal_details(trip_id);

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    day_id TEXT REFERENCES trip_days(id),
    item_id TEXT REFERENCES itinerary_items(id),
    stay_id TEXT REFERENCES stays(id),
    body TEXT NOT NULL CHECK(length(body) >= 1 AND length(body) <= 10000),
    pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK((day_id IS NOT NULL) + (item_id IS NOT NULL) + (stay_id IS NOT NULL) <= 1)
  );
  CREATE INDEX IF NOT EXISTS notes_server_seq_idx ON notes(server_seq);
  CREATE INDEX IF NOT EXISTS notes_trip_id_idx ON notes(trip_id);
  CREATE INDEX IF NOT EXISTS notes_day_id_idx ON notes(day_id);
  CREATE INDEX IF NOT EXISTS notes_item_id_idx ON notes(item_id);
  CREATE INDEX IF NOT EXISTS notes_stay_id_idx ON notes(stay_id);
`;

// ADR 0021. `reminders` mirrors PostgreSQL without user_id and carries the same CHECKs (exactly one
// target, anchor fits the target, offset range) so a bad write fails locally. `enabled` is INTEGER
// 0/1; repositories map it. `scheduled_notifications` is device-only and never synced: a projection
// of what was last handed to the OS, for the debug list and "scheduled for" lines (ADR 0020 Part 4).
// It has no FK to reminders on purpose: a row must outlive a deleted reminder until it is cancelled.
export const SCHEMA_V7 = `
  CREATE TABLE IF NOT EXISTS reminders (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    item_id TEXT REFERENCES itinerary_items(id),
    stay_id TEXT REFERENCES stays(id),
    anchor TEXT NOT NULL CHECK(anchor IN ('start', 'check_in', 'check_out')),
    offset_minutes INTEGER NOT NULL CHECK(offset_minutes >= 0 AND offset_minutes <= 10080),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK((item_id IS NOT NULL) + (stay_id IS NOT NULL) = 1),
    CHECK((item_id IS NOT NULL AND anchor = 'start') OR (stay_id IS NOT NULL AND anchor IN ('check_in', 'check_out')))
  );
  CREATE INDEX IF NOT EXISTS reminders_server_seq_idx ON reminders(server_seq);
  CREATE INDEX IF NOT EXISTS reminders_trip_id_idx ON reminders(trip_id);
  CREATE INDEX IF NOT EXISTS reminders_item_id_idx ON reminders(item_id);
  CREATE INDEX IF NOT EXISTS reminders_stay_id_idx ON reminders(stay_id);

  CREATE TABLE IF NOT EXISTS scheduled_notifications (
    key TEXT PRIMARY KEY NOT NULL,
    reminder_id TEXT NOT NULL,
    trip_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    scheduled_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS scheduled_notifications_reminder_id_idx ON scheduled_notifications(reminder_id);
`;

// ADR 0023. `expenses` and `expense_budgets` mirror PostgreSQL without user_id with the same CHECKs
// so a bad write fails locally. Money is INTEGER minor units. There is deliberately NO unique index
// on (trip_id, category, currency) for budgets: two offline devices may both create one, the device
// picks the effective budget (smallest id) and shows the duplicate (ADR 0023, option C).
export const SCHEMA_V8 = `
  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    item_id TEXT REFERENCES itinerary_items(id),
    stay_id TEXT REFERENCES stays(id),
    category TEXT NOT NULL CHECK(category IN ('accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other')),
    amount_minor INTEGER NOT NULL CHECK(amount_minor > 0 AND amount_minor <= 10000000000000),
    currency TEXT NOT NULL CHECK(currency GLOB '[A-Z][A-Z][A-Z]'),
    spent_on TEXT,
    title TEXT CHECK(title IS NULL OR (length(title) >= 1 AND length(title) <= 200)),
    note TEXT CHECK(note IS NULL OR (length(note) >= 1 AND length(note) <= 2000)),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK((item_id IS NOT NULL) + (stay_id IS NOT NULL) <= 1)
  );
  CREATE INDEX IF NOT EXISTS expenses_server_seq_idx ON expenses(server_seq);
  CREATE INDEX IF NOT EXISTS expenses_trip_id_idx ON expenses(trip_id);
  CREATE INDEX IF NOT EXISTS expenses_item_id_idx ON expenses(item_id);
  CREATE INDEX IF NOT EXISTS expenses_stay_id_idx ON expenses(stay_id);

  CREATE TABLE IF NOT EXISTS expense_budgets (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    category TEXT NOT NULL CHECK(category IN ('accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other')),
    currency TEXT NOT NULL CHECK(currency GLOB '[A-Z][A-Z][A-Z]'),
    amount_minor INTEGER NOT NULL CHECK(amount_minor > 0 AND amount_minor <= 10000000000000),
    version INTEGER NOT NULL DEFAULT 0,
    server_seq INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS expense_budgets_server_seq_idx ON expense_budgets(server_seq);
  CREATE INDEX IF NOT EXISTS expense_budgets_trip_id_idx ON expense_budgets(trip_id);
`;

// ADR 0024. LOCAL-ONLY table: no version, server_seq or outbox entry, never pushed or pulled (the
// file lives on this phone only). `file_name` is the generated `<id>.<ext>` inside the app's private
// document directory; `display_name` is what the user sees. `deleted_at` marks a row whose file is
// being removed: the sweep deletes the file, then the row.
export const SCHEMA_V9 = `
  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY NOT NULL,
    trip_id TEXT NOT NULL REFERENCES trips(id),
    item_id TEXT REFERENCES itinerary_items(id),
    stay_id TEXT REFERENCES stays(id),
    display_name TEXT NOT NULL CHECK(length(display_name) >= 1 AND length(display_name) <= 200),
    file_name TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL CHECK(mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/heic')),
    size_bytes INTEGER NOT NULL CHECK(size_bytes > 0 AND size_bytes <= 10485760),
    created_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK((item_id IS NOT NULL) + (stay_id IS NOT NULL) <= 1)
  );
  CREATE INDEX IF NOT EXISTS documents_trip_id_idx ON documents(trip_id);
  CREATE INDEX IF NOT EXISTS documents_item_id_idx ON documents(item_id);
  CREATE INDEX IF NOT EXISTS documents_stay_id_idx ON documents(stay_id);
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
    if (version < 4) {
      await db.execAsync(SCHEMA_V4);
      // Copy first, drop last: the old table is only removed once every row is safely migrated.
      await migrateLegacyItems(db);
      await db.execAsync('DROP TABLE IF EXISTS items');
    }
    if (version < 5) {
      // Purely additive: no existing row or outbox entry is touched.
      await db.execAsync(SCHEMA_V5);
    }
    if (version < 6) {
      // Purely additive, like V5.
      await db.execAsync(SCHEMA_V6);
    }
    if (version < 7) {
      // Purely additive, like V5 and V6.
      await db.execAsync(SCHEMA_V7);
    }
    if (version < 8) {
      // Purely additive: two new tables, no existing row or outbox entry is touched.
      await db.execAsync(SCHEMA_V8);
    }
    if (version < 9) {
      // Purely additive: one local-only table, no existing row or outbox entry is touched.
      await db.execAsync(SCHEMA_V9);
    }
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}
