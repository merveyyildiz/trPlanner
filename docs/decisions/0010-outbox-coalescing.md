# ADR 0010 — Outbox coalescing

- **Status:** Accepted
- **Date:** 2026-11-18
- **Phase:** 4 — Sync robustness & conflict handling

## Context

When the user edits the same record multiple times while offline, each edit produces a separate
outbox entry. The sync engine currently pushes them one at a time (one per entity per batch,
because the second edit is based on the version the first produces). With coalescing, consecutive
pending edits to the same entity are merged into a single outbox entry before push.

The offline-sync skill says: "Consecutive updates to the same entity while still `pending` may
be coalesced into one entry (merge patches, keep the earliest `base_version`/`base_snapshot`)."

## Options

### Option A — Coalesce at write time

- When inserting a new outbox entry for `(entity, entity_id)`, check if the most recent pending
  entry for that entity+id is also an `update`. If so, merge the new patch into the existing
  one (deep-merge, new values overwrite old ones) and keep the original `base_version` and
  `base_snapshot`.
- `create` + `update` can also coalesce: merge the update's patch into the create's patch.
- `update` + `delete` coalesces to `delete` (with the original `base_version`).
- `delete` entries are never coalesced further.
- Pros: fewer outbox entries, fewer server round-trips, smaller push payloads. The outbox stays
  compact even when the user tweaks a trip name five times.
- Cons: slightly more logic in the write path; the coalesced patch must be correct (the
  `base_snapshot` must reflect the original field values before any of the coalesced edits).
  Harder to debug individual edits (they are merged together).
- Cost: ~30 lines in the outbox write helper. Well-defined merge rules.

### Option B — Coalesce at push time (just before sending)

- Keep every outbox entry as-is. When `selectPushBatch` runs, merge consecutive entries for the
  same `(entity, entity_id)` into a single mutation on the fly.
- Pros: simpler write path; full edit history preserved locally for debugging.
- Cons: more outbox rows to read and process; the merge logic runs every push attempt; if the
  user has 50 edits to one trip, all 50 are loaded from SQLite each time. The in-memory merge
  must handle create+update, update+update, update+delete chains.
- Cost: similar complexity to Option A but in a different place; slightly worse read performance.

### Option C — No coalescing

- Push each edit individually. The server handles them one at a time (one round-trip per version).
- Pros: simplest code; each mutation is atomic and independently replayable.
- Cons: a user who edits a trip 10 times offline needs 10 sequential push round-trips (each
  bumps the version, the next depends on the new version). This is slow and wastes bandwidth.
  The outbox can grow large.
- Cost: none in code, significant in network round-trips and sync latency.

## Recommendation

**Option A (coalesce at write time).** It keeps the outbox small, reduces push round-trips
from N-per-entity to 1-per-entity, and the merge logic is straightforward because we control
the write path. The `base_snapshot` already captures the original field values, so the 3-way
merge remains correct.

Coalescing rules:

- `create` + `update` -> `create` with merged patch
- `update` + `update` -> `update` with merged patch, earliest `base_version`/`base_snapshot`
- `update` + `delete` -> `delete` with earliest `base_version`
- `create` + `delete` -> remove both entries (the record never needs to reach the server)
- `delete` + anything -> should not happen (deletes clear the entity from the outbox)

**Why this matters:** without coalescing, an offline session where the user tweaks a trip
several times produces a chain of dependent mutations that must push sequentially. Each one
waits for the server's version bump before the next can go. With coalescing, one round-trip
handles the whole chain.

## Decision

**Option A — Coalesce at write time.** Merge consecutive pending edits to same entity into one outbox entry. Rules: create+update→create, update+update→update, update+delete→delete, create+delete→remove both.

## Consequences

- The `addToOutbox` function gains a "coalesce" step: before inserting, check for a pending
  entry for the same entity+id and merge if applicable.
- `create + delete` cancellation means both entries are removed — the record never existed on
  the server, so nothing needs to sync.
- Tests must cover every coalescing combination and verify `base_snapshot` correctness.
- The outbox `id` of the coalesced entry stays the same (the original one); the `mutation_id`
  is replaced with the **new** one to avoid stale idempotency replays on the server.
