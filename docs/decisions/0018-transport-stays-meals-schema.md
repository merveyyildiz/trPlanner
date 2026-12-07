# ADR 0018 — Transport, stays and meal details: schema, sync and derived rows

- **Status:** Accepted
- **Date:** 2026-11-20
- **Phase:** 7 — Transportation, accommodation, food & notes

## Context

ADR 0002 (accepted) names 1:1 detail tables `transport`, `meal_details`, `stay_event` and a
`Stay` entity that "generates two `stay_event` items". The spec demands: departure/arrival in
separate zones, "+1" indicators, a derived (not stored) arrival row on the arrival day, check-in/out
on the right days, and "staying at" on in-between days, "derived not duplicated".

Current code: `itinerary_items` already has `start_local/start_tz` and `end_local/end_tz` with an
instant-based "end ≥ start" check (`itemTimingIssue`), and the timeline already renders `+N` end
labels (`timeline-model.ts`). The server applies one mutation per transaction; the device writes
row + outbox in one local transaction and pushes in `created_at` order. Phase 3 rows migrated in V4
may already have kinds `transport`/`meal`/`stay_event` with no details (read-only today).

## Part 1 — Where transport/meal times live (no real alternative)

The item's `start_*` is the departure (or meal/reservation time); `end_*` is the arrival. The
detail row never stores a time. Duration = `instant(end) − instant(start)` (existing helpers).
Reservation ref = item `booking_ref`, estimated cost = item `cost_*`. Why this matters: a second
copy of a time is a future merge conflict and the timeline, overview and Phase 8 reminders would
have to agree on which copy wins.

## Part 2 — How detail rows are stored and synced

### Option A — Separate 1:1 sync entities sharing the item's id (recommended)

- `transport` and `meal_details` tables whose `id` **is** the item id (`id uuid PK REFERENCES
itinerary_items(id)`), so 1:1 is enforced by the primary key. Registry parents: `itinerary_items`.
- Device: creating a flight = item row + transport row + two outbox entries in **one** local
  transaction (item first). Server: two mutations, each atomic; applier checks the item exists,
  same user/trip, `kind` matches, else `rejected NOT_FOUND`/`INVALID`. A detail for a tombstoned
  item is stored tombstoned (ADR 0012 3d reasoning).
- Readers treat a missing detail as "generic item of that kind" (covers the brief window between
  the two mutations on another device, and legacy V4 rows).
- Kind change away from `transport`/`meal` tombstones the detail in the same local transaction.
  Item delete (device and server) cascades a tombstone to the detail.
- Pros: matches ADR 0002 and the spec; per-field 3-way merge works unchanged; reuses
  `makeApplier`. Cons: two entities to wire (contract, applier, pull, device mapping, conflict
  labels); not atomic across the two server mutations.

### Option B — Flat nullable columns on `itinerary_items`

- ~14 kind-guarded columns (`transport_mode`, `carrier`, …, `meal_type`, `party_size`).
- Pros: atomic for free, zero new sync entities. Cons: wide sparse table, kind-specific CHECKs on
  a generic table; contradicts the accepted spec table list (would need a spec change).

### Option C — Nested detail object inside the item mutation

- Cons: the runner, the outbox coalescing (ADR 0010) and the 3-way merge all work on top-level
  fields; nested objects would conflict as a whole. Rejected as a protocol change for little gain.

**Recommendation: A.** The non-atomic window is harmless because readers already tolerate a
missing detail; Option B is the fallback if the user prefers fewer entities over the spec's table
list.

## Part 3 — Stays

`stays`: `id, user_id, trip_id, name (1..200), address ≤500, timezone (IANA, from the city
picker), check_in_date date NOT NULL, check_in_time 'HH:mm' NULL, check_out_date date NOT NULL,
check_out_time NULL, booking_ref, website, phone, email`, sync columns;
`CHECK (check_out_date > check_in_date)`; index `(trip_id, check_in_date) WHERE deleted_at IS NULL`.
Deviation from the domain's `check_in_local + tz`: a hotel has one zone, and dates are required
while times are optional (often unknown at booking).

### Option A — Materialised `stay_event` items (ADR 0002 as written)

- Stay row + two `itinerary_items` (kind `stay_event`) + two `stay_event` detail rows.
- Pros: check-in/out rows have a `sort_key`, so the user can drag them. Cons: 5 rows and 5
  mutations per stay; editing dates must move two items (multi-entity offline edit, more
  conflicts); times duplicated or split between stay and items.

### Option B — Fully derived rows from the stay (recommended)

- Only the `stays` row is stored. Pure function `stayRowsForDay(stays, dayDate)` returns:
  `check_in` row on `check_in_date`, `check_out` row on `check_out_date`, a "Staying at" context
  (day-level band, not a timeline row) on every date strictly between. A 4-night stay touches 5
  days: 2 rows + 3 bands, **0 stored items**.
- One mutation per stay edit; dates/times change in one place. The `stay_event` kind stays
  reserved (legacy V4 rows keep rendering read-only).
- Cons: derived rows cannot be dragged; Phase 8 reminders target the stay
  (`stay_check_in`/`stay_check_out`, already the skill's shape).

### Option C — Items for position only, times from the stay

- Cons: keeps the multi-entity date-move problem of A for one benefit (dragging). Rejected.

**Recommendation: B.** Revisit if users ask to reorder check-in rows.

## Part 4 — Derived-row placement (applies to stays and transport arrivals)

- **Arrival row:** for a transport item on day D whose `end_local` date ≠ D's date, a read-only
  "Arrival" row appears on the trip day whose date equals the arrival local date (later for "+1",
  earlier for westbound date-line "−1"), if that day exists. Labels show `+N`/`−N`
  (`timeline-model.ts` currently only handles `+N`).
- Pure `mergeDerivedRows(items, derived)` in `packages/shared/src/domain/`: a timed derived row is
  placed after the last timed item with start ≤ its instant (same rule as
  `placementKeyForTimed`); untimed check-out goes first, untimed check-in last. Stored `sort_key`s
  are never touched (AGENTS rule 2).
- Derived rows: not draggable, excluded from reorder neighbours (`neighboursOf`), gaps/overlaps
  computed with them as context only; tapping opens the source transport/stay.

## Decision

User choices (2026-11-21), all recommended options: **Part 2 — detail rows:** separate 1:1
`transport` and `meal_details` sync entities whose id equals the item's id. **Part 3 — stays:**
**only the stay is stored**; check-in, check-out and the "staying at" band are derived when a day
is shown (no stored `stay_event` items). This **refines accepted ADR 0002**, which described stored
`stay_event` items; for stays, ADR 0002's `stay_event` kind is no longer created in Phase 7.

## Consequences

- Three new sync entities: `transport`, `meal_details`, `stays` (+ `notes`, ADR 0017).
- ADR 0002's `stay_event` detail table is not created; ADR 0002 stays accepted with this ADR
  refining it. `travel-domain` skill updated in the same change.
- Phase 8 reminders: `transport` → item target; stays → stay target.
