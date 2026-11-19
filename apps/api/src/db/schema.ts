import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// IDs are UUIDv7 generated in application code; no DB default on purpose.

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name').notNull(),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('users_email_key')
      .on(t.email)
      .where(sql`${t.deletedAt} IS NULL`),
    check('users_email_length_check', sql`char_length(${t.email}) BETWEEN 3 AND 254`),
    check('users_display_name_length_check', sql`char_length(${t.displayName}) BETWEEN 1 AND 100`),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    familyId: uuid('family_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('refresh_tokens_user_id_idx').on(t.userId),
    index('refresh_tokens_family_id_idx').on(t.familyId),
  ],
);

export const passwordResets = pgTable(
  'password_resets',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('password_resets_user_id_idx').on(t.userId)],
);

export const userSyncState = pgTable('user_sync_state', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Tombstone retention (ADR 0009): soft-deleted rows are kept for 90 days so every device can pull
// the delete, then purged. The partial `deleted_at IS NOT NULL` indexes on each syncable table
// keep that purge query cheap without bloating the index with live rows. The purge job itself
// is not implemented yet.
export const trips = pgTable(
  'trips',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    primaryTimezone: text('primary_timezone').notNull(),
    coverUrl: text('cover_url'),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('trips_user_id_idx').on(t.userId),
    index('trips_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('trips_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('trips_user_id_end_date_idx')
      .on(t.userId, t.endDate)
      .where(sql`${t.deletedAt} IS NULL`),
    check('trips_name_length_check', sql`char_length(${t.name}) BETWEEN 1 AND 200`),
    check('trips_dates_order_check', sql`${t.endDate} >= ${t.startDate}`),
  ],
);

// No ON DELETE CASCADE between syncable tables: soft deletes are cascaded by the service so
// each child gets its own version bump and server_seq (otherwise deletes would not sync).
export const destinations = pgTable(
  'destinations',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    name: text('name').notNull(),
    countryCode: char('country_code', { length: 2 }),
    timezone: text('timezone').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    sortKey: text('sort_key').notNull(),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('destinations_user_id_idx').on(t.userId),
    index('destinations_trip_id_idx').on(t.tripId),
    index('destinations_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('destinations_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('destinations_trip_id_sort_key_idx')
      .on(t.tripId, t.sortKey)
      .where(sql`${t.deletedAt} IS NULL`),
    check('destinations_name_length_check', sql`char_length(${t.name}) BETWEEN 1 AND 200`),
    check('destinations_lat_range_check', sql`${t.lat} BETWEEN -90 AND 90`),
    check('destinations_lng_range_check', sql`${t.lng} BETWEEN -180 AND 180`),
  ],
);

export const tripDays = pgTable(
  'trip_days',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    date: date('date', { mode: 'string' }).notNull(),
    timezone: text('timezone').notNull(),
    title: text('title'),
    destinationId: uuid('destination_id').references(() => destinations.id),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('trip_days_trip_id_date_key')
      .on(t.tripId, t.date)
      .where(sql`${t.deletedAt} IS NULL`),
    index('trip_days_user_id_idx').on(t.userId),
    index('trip_days_trip_id_idx').on(t.tripId),
    index('trip_days_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('trip_days_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('trip_days_destination_id_idx').on(t.destinationId),
  ],
);

// Idempotency ledger for POST /v1/sync/push: replaying a mutation_id returns the stored result.
export const processedMutations = pgTable(
  'processed_mutations',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mutationId: uuid('mutation_id').notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id').notNull(),
    resultType: text('result_type').notNull(),
    resultData: jsonb('result_data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('processed_mutations_user_id_mutation_id_key').on(t.userId, t.mutationId),
    index('processed_mutations_created_at_idx').on(t.createdAt),
    check(
      'processed_mutations_result_type_check',
      sql`${t.resultType} IN ('applied', 'conflict', 'rejected')`,
    ),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type TripRow = typeof trips.$inferSelect;
export type DestinationRow = typeof destinations.$inferSelect;
export type TripDayRow = typeof tripDays.$inferSelect;
export type ProcessedMutationRow = typeof processedMutations.$inferSelect;
export type RefreshTokenRow = typeof refreshTokens.$inferSelect;
export type PasswordResetRow = typeof passwordResets.$inferSelect;
