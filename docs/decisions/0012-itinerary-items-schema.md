# ADR 0012 — Itinerary items: schema, local data migration, move-day rules

- **Status:** Accepted
- **Date:** 2026-11-19
- **Phase:** 5 — Daily itinerary & timeline

## Context

ADR 0002 (accepted) defines `ItineraryItem` via the `travel-domain` skill and schedules the table
for Phase 5. Phase 3 shipped a **local-only** SQLite `items` table (`SCHEMA_V2`,
`apps/mobile/src/features/data/schema.ts`) that diverges from ADR 0002:

| Local `items` (today)                                                       | ADR 0002 / skills                              |
| --------------------------------------------------------------------------- | ---------------------------------------------- |
| `day_id NOT NULL`                                                           | nullable (ideas list)                          |
| `start_time`, `end_time` (unvalidated text; UI only ever sets `start_time`) | `start_local`/`start_tz`, `end_local`/`end_tz` |
| kind `stay`                                                                 | `stay_event`                                   |
| `location_name`, `cost_amount`, `tags` (JSON)                               | `location_text`, `cost_minor`; no tags         |
| no booking fields, no outbox writes                                         | `booking_ref`, `booking_url`; synced           |

Its rows were never pushed (`item-operations.ts` writes no outbox; STATUS "Deferred" warned the
user). The UX spec (`docs/design/screens/day-timeline.md`) raises two open rules: timezone on move
between days, and whether ideas keep their time.

This ADR covers only Phase 5 columns. `place_id`, `lat`, `lng` (Phase 6) and kind detail tables
(Phase 7) are added by their phases.

## Part 1 — Table design (no real alternative; listed for review)

PostgreSQL `itinerary_items` (Drizzle, `apps/api/src/db/schema.ts`):

| Column                                                            | Type                  | Rule                                                                        |
| ----------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------- |
| `id`                                                              | uuid PK               | client UUIDv7                                                               |
| `user_id`                                                         | uuid not null → users | ownership                                                                   |
| `trip_id`                                                         | uuid not null → trips | scope                                                                       |
| `day_id`                                                          | uuid null → trip_days | NULL = idea (unscheduled)                                                   |
| `kind`                                                            | text not null         | `CHECK kind IN ('activity','note','place','meal','transport','stay_event')` |
| `title`                                                           | text not null         | `char_length 1..200`                                                        |
| `description`                                                     | text null             | `≤ 5000`                                                                    |
| `start_local`, `end_local`                                        | text null             | `CHECK ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'`                                 |
| `start_tz`, `end_tz`                                              | text null             | IANA, validated in Zod                                                      |
| `duration_minutes`                                                | integer null          | `CHECK 1..10080`                                                            |
| `location_text`                                                   | text null             | `≤ 500`                                                                     |
| `cost_minor`                                                      | bigint null           | `CHECK ≥ 0`                                                                 |
| `cost_currency`                                                   | char(3) null          | `CHECK ~ '^[A-Z]{3}$'`                                                      |
| `booking_ref`                                                     | text null             | `≤ 100`                                                                     |
| `booking_url`                                                     | text null             | `≤ 2000`, `CHECK ~ '^https?://'`                                            |
| `sort_key`                                                        | text not null         | fractional index (ADR 0007)                                                 |
| `version`, `server_seq`, `created_at`, `updated_at`, `deleted_at` | standard sync columns |                                                                             |

Constraints:
`itinerary_items_start_pair_check ((start_local IS NULL) = (start_tz IS NULL))`,
`itinerary_items_end_pair_check ((end_local IS NULL) = (end_tz IS NULL))`,
`itinerary_items_end_needs_start_check (end_local IS NULL OR start_local IS NOT NULL)`,
`itinerary_items_cost_pair_check ((cost_minor IS NULL) = (cost_currency IS NULL))`.
"End instant ≥ start instant" crosses zones, so it is checked in the shared Zod refinement (via
`toInstant`), not in SQL. "`day_id`'s trip = `trip_id`" is checked in the service.
End and duration may both be set; **end wins** (travel-domain rule).

Indexes: `itinerary_items_user_id_server_seq_idx (user_id, server_seq)`,
`itinerary_items_trip_id_idx (trip_id)`,
`itinerary_items_day_id_sort_key_idx (day_id, sort_key) WHERE deleted_at IS NULL`,
`itinerary_items_ideas_idx (trip_id, sort_key) WHERE day_id IS NULL AND deleted_at IS NULL`.

SQLite mirror `itinerary_items`: same columns and CHECKs with SQLite types, **without `user_id`**
(matches the existing device tables: one signed-in user per local DB). Same partial indexes plus
`server_seq`.

Sync: entity `itinerary_items` in `SYNC_ENTITY_REGISTRY` with `parent: 'trip_days'`; wire format
snake_case like the other entities. No REST endpoints: the app reads SQLite and writes via
`/v1/sync/push` — a `GET /trips/:id/items` route would be unused code (rejected as overengineering).

Deliberately deferred: derived `starts_at_utc` (only needed for server-side time queries; reminders
are computed on device in Phase 8).

## Part 2 — Existing local `items` rows (decision needed, **requires approval**: drops a table)

### Option A — Migrate in SQLite V4, then sync them

- V4 (one transaction, ADR 0006): create `itinerary_items`; copy rows from `items` joined to
  `trip_days`: `start_local = day.date || 'T' || start_time` and `start_tz = day.timezone` **only
  when** `start_time` matches `HH:mm`, otherwise time NULL and the raw text appended to
  `description` ("Saat: …"); same for `end_time` (+1 day if `end < start`); `stay` → `stay_event`;
  `location_name` → `location_text`; `cost_amount` + `cost_currency` → kept only when both are set;
  `tags` dropped (never editable in the UI). Then, in JS inside the same transaction, insert one
  outbox `create` per migrated live row (`base_version 0`), skip tombstones, and `DROP TABLE items`.
- Pros: nothing the user typed is lost; rows start syncing on the next run.
- Cons: ~80 lines of one-off migration code plus an upgrade test (V3 fixture → V4).

### Option B — Drop `items` in V4

- Pros: trivial.
- Cons: deletes whatever the user entered since Phase 3. Violates "local edits are never silently
  lost" in spirit, even with the earlier warning.

**Recommendation: A.** Losing a traveller's entries is the one failure this app must not have; the
cost is small and the upgrade test doubles as the template for later device migrations.
Why this matters: device migrations run on real phones with data you cannot see; unlike the server,
you cannot fix forward by hand.

## Part 3 — Move-to-day and ideas time rules (decision needed)

Pure function `moveItemTimes(item, sourceTz | null, target: { date, timezone } | null)` in
`packages/shared/src/domain/itinerary.ts`.

**3a. Wall-clock and date** (spec-fixed): keep `HH:mm`; date part := target date; `end_local`
shifts by the same day delta as start (a 23:00 → 01:30 +1 span stays intact).

**3b. Timezone when source and target day zones differ**

- Option A — **Follow the day if it followed the day**: if `start_tz == source day tz`, adopt the
  target day's tz (same for `end_tz`); if the user had set a different zone, keep it. _Recommended_
  (matches the UX spec): "09:00 breakfast" moved from a Rome day to a Tokyo day means 09:00 Tokyo.
- Option B — Always keep the item's zone. Correct instant-wise but surprising: the item would
  show as "09:00 Roma saati" on a Tokyo day.
- Option C — Always adopt the target zone. Loses deliberate per-item zones.

**3c. Moving to ideas**

- Option A — **Keep time fields** (hidden in the list, shown muted as "önceki saat 09:30"); moving
  back runs 3a with the target day. From ideas the "source tz" is unknown, so the item adopts the
  target day's tz when `start_tz` equals the trip's `primary_timezone`, else keeps it. _Recommended_
  (undo-friendly; nothing is discarded silently).
- Option B — Clear times on unscheduling. Simpler model, but the user loses data on a round trip.

**3d. Days removed by a trip-date change** (needed now that items sync): items on a removed day
move to ideas (`day_id = NULL`, times kept) instead of being deleted.

- Device: done in the same local transaction as the day tombstone (`trip-operations.ts`), one outbox
  `update` per item.
- Server: the day-delete applier does the same for any live items still pointing at that day, and an
  item create/update that references a tombstoned day is stored with `day_id = NULL`. If the device
  already sent its own move, the stale-version conflict auto-rebases (both sides set
  `day_id = null`, so no field is contested). _Recommended_ over rejecting the mutation, which would
  surface a permanent error for something the user did not do wrong. A full "ask the user" dialog
  (travel-domain rule) stays **Deferred**; moving to ideas is non-destructive and reversible.

## Recommendation (summary)

Part 1 as specified; Part 2 **A**; 3b **A**; 3c **A**; 3d as described.

## Decision

User choices (2026-11-19), all recommended options:

- **Part 2 — existing local items: "Taşı ve sync et".** SQLite V4 migrates the Phase 3 local
  `items` rows into `itinerary_items`, queues them in the outbox, then drops `items` (the `tags`
  field is dropped).
- **3b — moving across timezones:** the item takes the target day's zone if its zone matched the
  source day's zone; otherwise it keeps its own zone. Wall-clock time is preserved.
- **3c — ideas keep their time:** an item moved to Fikirler keeps its times (shown muted) and gets
  them back on the new date when moved to a day.
- **3d — days removed by a trip-date change:** their items move to Fikirler on device and server.
  The "ask the user" dialog is deferred.

## Consequences

- New Postgres migration (additive) and SQLite V4 (creates `itinerary_items`, migrates, drops
  `items`).
- Trip delete must also tombstone items (server cascade + device outbox).
- `ENTITY_APPLIERS` and the generic mutation runner move out of `modules/trips/apply.ts` into the
  sync module so the new `modules/itinerary/` applier plugs in without trips importing items.
- Phase 6/7 add columns/detail tables through their own migrations; kinds are already reserved.
