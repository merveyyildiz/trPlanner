# ADR 0015 — Places: schema, item link, sync and delete semantics

- **Status:** Accepted
- **Date:** 2026-11-20
- **Phase:** 6 — Places & daily map

## Context

ADR 0002 lists `Place` as a trip-scoped entity scheduled for Phase 6; the `travel-domain` skill
defines its fields; ADR 0012 reserved `place_id`, `lat`, `lng` on `itinerary_items` for Phase 6.
The spec excludes a cross-trip place library. Current code: `itinerary_items` has `location_text`
only; the sync registry (`packages/shared/src/contracts/sync.ts`) has one `parent` per entity and
`SYNC_ENTITIES_PUSH_ORDER` is derived from it (used by pull listing; device push follows outbox
`created_at`). Device schema is at V4 (ADR 0006 `PRAGMA user_version`).

## Part 1 — `places` table (no real alternative; listed for review)

PostgreSQL `places` (module `apps/api/src/modules/places/`):

| Column                                                            | Type                  | Rule                                                                                                                     |
| ----------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `id`                                                              | uuid PK               | client UUIDv7                                                                                                            |
| `user_id`                                                         | uuid not null → users | ownership                                                                                                                |
| `trip_id`                                                         | uuid not null → trips | trip-scoped (no global library)                                                                                          |
| `name`                                                            | text not null         | `char_length 1..200`                                                                                                     |
| `category`                                                        | text not null         | `CHECK IN ('attraction','restaurant','cafe','bakery','bar','shop','museum','park','viewpoint','other')`, default `other` |
| `address`                                                         | text null             | `≤ 500`                                                                                                                  |
| `lat`, `lng`                                                      | double precision null | range CHECKs; `places_coords_pair_check ((lat IS NULL) = (lng IS NULL))`                                                 |
| `provider`                                                        | text null             | `CHECK IN ('geoapify')` (extend by migration); NULL = manual                                                             |
| `provider_place_id`                                               | text null             | `≤ 500`; `places_provider_pair_check ((provider IS NULL) = (provider_place_id IS NULL))`                                 |
| `website`, `phone`                                                | text null             | `≤ 2000` + `^https?://`; `≤ 50`                                                                                          |
| `version`, `server_seq`, `created_at`, `updated_at`, `deleted_at` | standard sync columns |                                                                                                                          |

Indexes: `places_user_id_server_seq_idx`, `places_trip_id_name_idx (trip_id, name) WHERE deleted_at
IS NULL`. **No unique** on `(trip_id, provider_place_id)`: two offline devices saving the same
place would turn into a permanent `rejected`; the device reuses an existing live row with the same
provider id instead (soft dedupe).

Deliberately **not** included: `notes` (Notes are their own entity with `target_type = 'place'` in
Phase 7 — one source of truth), `timezone` (ADR 0013 follow-up, not in scope), opening hours,
photos, ratings (provider content we may not store; also "smart" territory).

SQLite V5 mirror: same columns without `user_id`, plus `sync_state`; same CHECKs and partial index.

## Part 2 — How items get a location (decision needed)

Add `itinerary_items.place_id uuid null → places(id)` + index `itinerary_items_place_id_idx`.

### Option A — `place_id` only; markers come from the linked place (recommended)

- A located item = item with `place_id` whose place has coords. Marker position, address and
  "No location" hint all derive from the place. `location_text` stays as the user's free text for
  unlinked items (and for the manual-entry fallback text).
- Item `lat`/`lng` columns are **not added now**: no Phase 6 UI writes ad-hoc coords (search creates
  a Place; manual entry has no coords). Transport/stay endpoints (Phase 7) get their own coords.
- Pros: one source of truth for a location; editing a place moves its marker on every day.
  Cons: an ad-hoc pin without a Place is impossible until a later ADR adds it.

### Option B — `place_id` + item `lat`/`lng` (as ADR 0012 anticipated)

- Precedence: linked place coords, else item coords. Pros: future-proof. Cons: two coordinate
  sources and a precedence rule with no writer in this phase — rejected as premature.

### Option C — Copy coords onto the item at link time

- Cons: two copies drift (edit place ≠ marker moves), extra conflict surface. Rejected.

**Recommendation: A.** Why this matters: every duplicated field in a synced schema is a future
merge conflict; add item coords when a feature actually writes them.

Display rule: linked item shows `place.name` + `place.address` as its location line; `location_text`
is shown only when `place_id` is NULL. Item `title` stays independent (defaults to place name on
add; user may rename).

## Part 3 — Sync registration

- Registry entry `places` with parent `trips`. Change `SyncEntityMeta.parent: string | null` to
  `parents: readonly string[]` so `itinerary_items` declares `['trip_days', 'places']` and the
  derived order is trips → destinations → places → trip_days → itinerary_items (update the existing
  order test). Small, type-checked change; avoids relying on object-key order.
- Server item applier: `place_id` must reference a live place of the **same user and trip**, else
  `rejected NOT_FOUND`; a tombstoned place is stored as `place_id = NULL` (mirrors ADR 0012 3d).
- Device: place + item created by "add from search" are written in **one** local transaction
  (place outbox entry first, so `created_at` order pushes the parent first).

## Part 4 — Delete semantics (decision needed)

- **Remove from day** (map or list): the item is moved to Fikirler (`day_id = NULL`) or deleted —
  the existing Phase 5 actions. The Place is untouched and stays in the trip's saved list.
- **Delete place** (saved list) when live items link to it:
  - Option A — ask: "Unlink (keep N plans)" sets `place_id = NULL` and `location_text :=
name + ', ' + address` (if `location_text` was empty), or "Delete plans too" tombstones them.
    Device: same transaction, one outbox entry per item. Server: place-delete applier nulls
    `place_id` on any remaining live items (auto-rebase covers the overlap). _Recommended_
    (travel-domain rule; nothing silently lost).
  - Option B — block deletion while items use it. Simpler, but forces the user to hunt items down.
- Trip delete tombstones its places (server cascade + device outbox), like items.

## Part 5 — Migration impact

- Postgres: additive migration (create `places`, add nullable `itinerary_items.place_id` + FK +
  index). No data rewrite.
- SQLite V5 (one transaction, ADR 0006): `CREATE TABLE places`; `ALTER TABLE itinerary_items ADD
COLUMN place_id TEXT REFERENCES places(id)` (allowed in SQLite because the default is NULL).
  Existing rows and pending outbox entries are untouched. Upgrade test: V4 fixture with pending
  items → V5.
- Contracts: `PlaceCreatePatch`/`PlaceUpdatePatch`/`PlaceWire` in `contracts/places.ts`;
  `place_id: z.uuid().nullable()` added to item create (default null), update and wire schemas.
  Older app builds never send `place_id`, so the change is backwards compatible.
- Not destructive; no approval beyond this ADR needed.

## Recommendation

Part 1 as specified; Part 2 **A**; Part 3 as described; Part 4 **A**.

## Decision

User choice (2026-11-20): **Accepted as recommended** — Part 1 as specified (trip-scoped `places`
table), Part 2 **A** (item location comes from the linked place via `itinerary_items.place_id`; no
item lat/lng columns now), Part 3 as described (sync registration), Part 4 **A** (deleting a place
used by plans asks: unlink — place name/address copied into `location_text` — or delete those plans
too). A cross-trip place library stays out of scope.

## Consequences

- New sync entity end to end (contract, applier, pull listing, device mapping, cascade on trip delete).
- Markers are a pure function of `(items, placesById)` — testable without a map.
- Ad-hoc item coordinates and place timezones remain open for later ADRs.
