import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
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

// ADR 0012. day_id NULL = idea (unscheduled). Wall-clock times are local text + IANA zone; the
// cross-zone "end not before start" rule lives in the shared Zod refinement and the applier.
export const itineraryItems = pgTable(
  'itinerary_items',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    dayId: uuid('day_id').references(() => tripDays.id),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    startLocal: text('start_local'),
    startTz: text('start_tz'),
    endLocal: text('end_local'),
    endTz: text('end_tz'),
    durationMinutes: integer('duration_minutes'),
    locationText: text('location_text'),
    costMinor: bigint('cost_minor', { mode: 'number' }),
    costCurrency: char('cost_currency', { length: 3 }),
    bookingRef: text('booking_ref'),
    bookingUrl: text('booking_url'),
    sortKey: text('sort_key').notNull(),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('itinerary_items_user_id_idx').on(t.userId),
    index('itinerary_items_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('itinerary_items_trip_id_idx').on(t.tripId),
    index('itinerary_items_day_id_idx').on(t.dayId),
    index('itinerary_items_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('itinerary_items_day_id_sort_key_idx')
      .on(t.dayId, t.sortKey)
      .where(sql`${t.deletedAt} IS NULL`),
    index('itinerary_items_ideas_idx')
      .on(t.tripId, t.sortKey)
      .where(sql`${t.dayId} IS NULL AND ${t.deletedAt} IS NULL`),
    check(
      'itinerary_items_kind_check',
      sql`${t.kind} IN ('activity', 'note', 'place', 'meal', 'transport', 'stay_event')`,
    ),
    check('itinerary_items_title_length_check', sql`char_length(${t.title}) BETWEEN 1 AND 200`),
    check('itinerary_items_description_length_check', sql`char_length(${t.description}) <= 5000`),
    check(
      'itinerary_items_start_local_format_check',
      sql`${t.startLocal} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'`,
    ),
    check(
      'itinerary_items_end_local_format_check',
      sql`${t.endLocal} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'`,
    ),
    check(
      'itinerary_items_start_pair_check',
      sql`(${t.startLocal} IS NULL) = (${t.startTz} IS NULL)`,
    ),
    check('itinerary_items_end_pair_check', sql`(${t.endLocal} IS NULL) = (${t.endTz} IS NULL)`),
    check(
      'itinerary_items_end_needs_start_check',
      sql`${t.endLocal} IS NULL OR ${t.startLocal} IS NOT NULL`,
    ),
    check('itinerary_items_duration_range_check', sql`${t.durationMinutes} BETWEEN 1 AND 10080`),
    check('itinerary_items_location_text_length_check', sql`char_length(${t.locationText}) <= 500`),
    check('itinerary_items_cost_minor_check', sql`${t.costMinor} >= 0`),
    check('itinerary_items_cost_currency_format_check', sql`${t.costCurrency} ~ '^[A-Z]{3}$'`),
    check(
      'itinerary_items_cost_pair_check',
      sql`(${t.costMinor} IS NULL) = (${t.costCurrency} IS NULL)`,
    ),
    check('itinerary_items_booking_ref_length_check', sql`char_length(${t.bookingRef}) <= 100`),
    check(
      'itinerary_items_booking_url_check',
      sql`char_length(${t.bookingUrl}) <= 2000 AND ${t.bookingUrl} ~ '^https?://'`,
    ),
  ],
);

// ADR 0018. 1:1 detail of an itinerary item of kind `transport`: the PK is the item's id, so the
// primary key enforces the 1:1. Times live on the item (start_* departure, end_* arrival). Every
// detail column is optional for every mode; the mode-specific field set is presentation only.
export const transport = pgTable(
  'transport',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => itineraryItems.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    mode: text('mode').notNull(),
    carrier: text('carrier'),
    number: text('number'),
    fromName: text('from_name'),
    toName: text('to_name'),
    fromCode: text('from_code'),
    toCode: text('to_code'),
    terminal: text('terminal'),
    gate: text('gate'),
    platform: text('platform'),
    coach: text('coach'),
    seat: text('seat'),
    travelClass: text('travel_class'),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('transport_user_id_idx').on(t.userId),
    index('transport_trip_id_idx').on(t.tripId),
    index('transport_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('transport_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    check(
      'transport_mode_check',
      sql`${t.mode} IN ('flight', 'train', 'bus', 'ferry', 'car', 'other')`,
    ),
    check('transport_carrier_length_check', sql`char_length(${t.carrier}) <= 100`),
    check('transport_number_length_check', sql`char_length(${t.number}) <= 50`),
    check('transport_from_name_length_check', sql`char_length(${t.fromName}) <= 200`),
    check('transport_to_name_length_check', sql`char_length(${t.toName}) <= 200`),
    check('transport_from_code_format_check', sql`${t.fromCode} ~ '^[A-Z0-9]{2,8}$'`),
    check('transport_to_code_format_check', sql`${t.toCode} ~ '^[A-Z0-9]{2,8}$'`),
    check('transport_terminal_length_check', sql`char_length(${t.terminal}) <= 50`),
    check('transport_gate_length_check', sql`char_length(${t.gate}) <= 50`),
    check('transport_platform_length_check', sql`char_length(${t.platform}) <= 50`),
    check('transport_coach_length_check', sql`char_length(${t.coach}) <= 50`),
    check('transport_seat_length_check', sql`char_length(${t.seat}) <= 50`),
    check('transport_travel_class_length_check', sql`char_length(${t.travelClass}) <= 50`),
  ],
);

// ADR 0018. Only the stay is stored; check-in/out rows and the "staying at" band are derived. A
// stay is independent of trip days (removing a day never deletes it) and carries one IANA zone.
export const stays = pgTable(
  'stays',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    name: text('name').notNull(),
    address: text('address'),
    timezone: text('timezone').notNull(),
    checkInDate: date('check_in_date', { mode: 'string' }).notNull(),
    checkInTime: text('check_in_time'),
    checkOutDate: date('check_out_date', { mode: 'string' }).notNull(),
    checkOutTime: text('check_out_time'),
    bookingRef: text('booking_ref'),
    bookingUrl: text('booking_url'),
    costMinor: bigint('cost_minor', { mode: 'number' }),
    costCurrency: char('cost_currency', { length: 3 }),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('stays_user_id_idx').on(t.userId),
    index('stays_trip_id_idx').on(t.tripId),
    index('stays_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('stays_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('stays_trip_id_check_in_date_idx')
      .on(t.tripId, t.checkInDate)
      .where(sql`${t.deletedAt} IS NULL`),
    check('stays_name_length_check', sql`char_length(${t.name}) BETWEEN 1 AND 200`),
    check('stays_address_length_check', sql`char_length(${t.address}) <= 500`),
    check('stays_dates_order_check', sql`${t.checkOutDate} > ${t.checkInDate}`),
    check(
      'stays_check_in_time_format_check',
      sql`${t.checkInTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      'stays_check_out_time_format_check',
      sql`${t.checkOutTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check('stays_cost_minor_check', sql`${t.costMinor} >= 0`),
    check('stays_cost_currency_format_check', sql`${t.costCurrency} ~ '^[A-Z]{3}$'`),
    check('stays_cost_pair_check', sql`(${t.costMinor} IS NULL) = (${t.costCurrency} IS NULL)`),
    check('stays_booking_ref_length_check', sql`char_length(${t.bookingRef}) <= 100`),
    check(
      'stays_booking_url_check',
      sql`char_length(${t.bookingUrl}) <= 2000 AND ${t.bookingUrl} ~ '^https?://'`,
    ),
  ],
);

// ADR 0018. 1:1 detail of an itinerary item of kind `meal`: the PK is the item's id. Reservation
// time, cost, booking ref and location stay on the item.
export const mealDetails = pgTable(
  'meal_details',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => itineraryItems.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    mealType: text('meal_type'),
    partySize: integer('party_size'),
    website: text('website'),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('meal_details_user_id_idx').on(t.userId),
    index('meal_details_trip_id_idx').on(t.tripId),
    index('meal_details_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('meal_details_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    check(
      'meal_details_meal_type_check',
      sql`${t.mealType} IN ('breakfast', 'brunch', 'lunch', 'dinner', 'coffee', 'snack', 'drinks')`,
    ),
    check('meal_details_party_size_check', sql`${t.partySize} BETWEEN 1 AND 30`),
    check(
      'meal_details_website_check',
      sql`char_length(${t.website}) <= 2000 AND ${t.website} ~ '^https?://'`,
    ),
  ],
);

// ADR 0017. Plain-text notes; exclusive arc of target FKs (at most one of day/item/stay, none =
// trip-level). Soft deletes do not cascade through FKs, so the services tombstone notes explicitly.
export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    dayId: uuid('day_id').references(() => tripDays.id),
    itemId: uuid('item_id').references(() => itineraryItems.id),
    stayId: uuid('stay_id').references(() => stays.id),
    body: text('body').notNull(),
    pinned: boolean('pinned').notNull().default(false),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('notes_user_id_idx').on(t.userId),
    index('notes_trip_id_idx').on(t.tripId),
    index('notes_day_id_idx').on(t.dayId),
    index('notes_item_id_idx').on(t.itemId),
    index('notes_stay_id_idx').on(t.stayId),
    index('notes_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('notes_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('notes_trip_id_live_idx')
      .on(t.tripId)
      .where(sql`${t.deletedAt} IS NULL`),
    check('notes_body_length_check', sql`char_length(${t.body}) BETWEEN 1 AND 10000`),
    check(
      'notes_single_target_check',
      sql`num_nonnulls(${t.dayId}, ${t.itemId}, ${t.stayId}) <= 1`,
    ),
  ],
);

// ADR 0021. A reminder is an offset from one timed event: exactly one of item_id / stay_id, with an
// anchor naming which time of the target. Soft deletes do not cascade through FKs, so the services
// tombstone reminders explicitly. No UNIQUE on (target, anchor, offset): two offline devices may add
// the same preset and a unique violation would be a permanently rejected push.
export const reminders = pgTable(
  'reminders',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    itemId: uuid('item_id').references(() => itineraryItems.id),
    stayId: uuid('stay_id').references(() => stays.id),
    anchor: text('anchor').notNull(),
    offsetMinutes: integer('offset_minutes').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('reminders_user_id_idx').on(t.userId),
    index('reminders_trip_id_idx').on(t.tripId),
    index('reminders_item_id_idx').on(t.itemId),
    index('reminders_stay_id_idx').on(t.stayId),
    index('reminders_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('reminders_deleted_at_idx')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index('reminders_trip_id_live_idx')
      .on(t.tripId)
      .where(sql`${t.deletedAt} IS NULL`),
    check('reminders_single_target_check', sql`num_nonnulls(${t.itemId}, ${t.stayId}) = 1`),
    check(
      'reminders_anchor_check',
      sql`(${t.itemId} IS NOT NULL AND ${t.anchor} = 'start') OR (${t.stayId} IS NOT NULL AND ${t.anchor} IN ('check_in', 'check_out'))`,
    ),
    check('reminders_offset_check', sql`${t.offsetMinutes} BETWEEN 0 AND 10080`),
  ],
);

// ADR 0023. An actual spend in integer minor units + currency, optionally linked to ONE item or
// stay. Soft deletes do not cascade through FKs, so the services tombstone expenses explicitly.
export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    itemId: uuid('item_id').references(() => itineraryItems.id),
    stayId: uuid('stay_id').references(() => stays.id),
    category: text('category').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    spentOn: date('spent_on', { mode: 'string' }),
    title: text('title'),
    note: text('note'),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('expenses_user_id_idx').on(t.userId),
    index('expenses_trip_id_idx').on(t.tripId),
    index('expenses_item_id_idx').on(t.itemId),
    index('expenses_stay_id_idx').on(t.stayId),
    index('expenses_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('expenses_trip_id_live_idx')
      .on(t.tripId)
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      'expenses_category_check',
      sql`${t.category} IN ('accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other')`,
    ),
    check(
      'expenses_amount_check',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 10000000000000`,
    ),
    check('expenses_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('expenses_single_link_check', sql`num_nonnulls(${t.itemId}, ${t.stayId}) <= 1`),
    check('expenses_title_length_check', sql`char_length(${t.title}) BETWEEN 1 AND 200`),
    check('expenses_note_length_check', sql`char_length(${t.note}) BETWEEN 1 AND 2000`),
  ],
);

// ADR 0023. One budget per (trip, category, currency) by convention only: no UNIQUE, because two
// offline devices may each create the same budget and the server must not reject valid input. The
// device shows both and picks the smallest id as effective.
export const expenseBudgets = pgTable(
  'expense_budgets',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id),
    category: text('category').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    version: integer('version').notNull().default(1),
    serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('expense_budgets_user_id_idx').on(t.userId),
    index('expense_budgets_trip_id_idx').on(t.tripId),
    index('expense_budgets_user_id_server_seq_idx').on(t.userId, t.serverSeq),
    index('expense_budgets_trip_id_live_idx')
      .on(t.tripId)
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      'expense_budgets_category_check',
      sql`${t.category} IN ('accommodation', 'transport', 'food', 'activities', 'shopping', 'fees', 'other')`,
    ),
    check('expense_budgets_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      'expense_budgets_amount_check',
      sql`${t.amountMinor} > 0 AND ${t.amountMinor} <= 10000000000000`,
    ),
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
export type ItineraryItemRow = typeof itineraryItems.$inferSelect;
export type TransportRow = typeof transport.$inferSelect;
export type StayRow = typeof stays.$inferSelect;
export type MealDetailsRow = typeof mealDetails.$inferSelect;
export type NoteRow = typeof notes.$inferSelect;
export type ReminderRow = typeof reminders.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;
export type ExpenseBudgetRow = typeof expenseBudgets.$inferSelect;
export type ProcessedMutationRow = typeof processedMutations.$inferSelect;
export type RefreshTokenRow = typeof refreshTokens.$inferSelect;
export type PasswordResetRow = typeof passwordResets.$inferSelect;
