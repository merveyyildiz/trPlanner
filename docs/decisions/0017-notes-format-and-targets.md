# ADR 0017 — Notes: format and target design

- **Status:** Accepted
- **Date:** 2026-11-20
- **Phase:** 7 — Transportation, accommodation, food & notes

## Context

Spec decision #3 (plain text vs light markdown) and the `notes` table "(polymorphic target)".
Phase 7 builds five levels: trip, day, item, transport, stay (`place` arrives with Phase 6).
Constraints: AGENTS §7 "real foreign keys", soft deletes cascade in services (database
conventions), never silently lose user text (rule 3), one source of truth (rule 6). Sync applies
one mutation per transaction (`apps/api/src/modules/sync/runner.ts`). ADR 0018 (proposed) makes
`transport` a 1:1 detail of an `itinerary_items` row with the **same id**.

## Part 1 — Format (decision #3)

### Option A — Plain text (recommended)

- Stored and shown as typed; line breaks preserved; `https://` URLs made tappable by a small
  in-house linkifier (pure function in `packages/shared`, unit-tested).
- Pros: no dependency, no rendering edge cases, accessible as-is, safe. Cons: no bold/lists.

### Option B — Light markdown

- Needs a renderer. The common one, `react-native-markdown-display`, is no longer actively
  maintained upstream (latest 7.0.2; its docs point to `react-native-enriched-markdown`) —
  sources: https://github.com/iamacup/react-native-markdown-display (docs mirror notice),
  https://packages.ecosyste.ms/registries/npmjs.org/packages/react-native-markdown-display.
- Pros: lists/bold for packing-style notes. Cons: new dependency, users must learn syntax on a
  phone keyboard, raw `**` shows wherever we render plain previews (overview, conflict sheet).

**Recommendation: A.** Plain text is forward-compatible: if markdown is added later, existing
notes render unchanged.

## Part 2 — Target design

### Option A — `target_type` + `target_id` (classic polymorphic)

- `target_type IN ('trip','day','item','stay')`, `target_id uuid`, no FK.
- Pros: adding Phase 6 `place` = widen one CHECK. Cons: the DB cannot prevent orphans; every
  integrity rule lives in the applier; two columns per lookup.

### Option B — Exclusive arc: one nullable FK column per target (recommended)

- `trip_id NOT NULL` (always; scope + trip-level notes), `day_id`, `item_id`, `stay_id` nullable
  real FKs. `notes_single_target_check (num_nonnulls(day_id, item_id, stay_id) <= 1)`; all NULL =
  trip-level note. Phase 6 adds `place_id` and widens the check (additive).
- Pros: real FKs on both databases, a plain index per target, no orphan by construction, simple
  device queries (`WHERE day_id = ?`). Cons: one column per future target.
- Why this matters: with soft deletes a FK does not cascade, but it still guarantees a note never
  points at a row that never existed or belongs to another trip's id space.

### Option C — One table per target / a `notes` text column on each entity

- Rejected: five sync entities for one concept (overengineering), or no pinning and no multiple
  notes per target.

**Recommendation: B.**

### "Transport" level

A transport leg is an item of kind `transport` (ADR 0018), so a transport note is an `item_id`
note on that item. A separate `transport_id` column would give two ways to attach text to the same
leg. The UI still offers "Notes" on the transport screen, so the exit criterion's five levels are
all reachable; the test suite proves it with a note on a transport item. **Flagged for the user:**
this interprets "transport" as a UI level, not a sixth column.

## Part 3 — Rules (both options)

- Columns: `body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000)`,
  `pinned boolean NOT NULL DEFAULT false`, standard sync columns, `user_id`.
- **Ownership in the applier:** every referenced target must be a live-or-tombstoned row of the
  **same user and same `trip_id`**, else `rejected NOT_FOUND` (never reveals existence). A target
  set is immutable after create except for the re-targeting below (no "move note" UI in v1).
- **Pinned:** any level may be pinned; the overview lists pinned notes of the trip (all levels)
  with a link to their target. No cap; ordering by `created_at` desc (presentation).
- **Cascades (service-level, same transaction, one tombstone/version bump each):**
  - Trip deleted → all its notes tombstoned.
  - Item or stay deleted by the user → its notes tombstoned (the delete confirmation names the
    note count, product-ux).
  - Day removed by a trip-date change → its notes are **re-targeted to the trip** (`day_id = NULL`),
    mirroring ADR 0012 3d (items go to ideas). Nothing typed is lost.
  - A note create that targets a tombstoned item/stay is stored already tombstoned (same
    `deleted_at`), not rejected — the user did nothing wrong (ADR 0012 3d reasoning).
- Overlap with `itinerary_items.description` and kind `note` items: kept as is; product-ux decides
  how the item sheet presents description vs notes.

## Decision

User choice (2026-11-21): **Accepted as recommended.** Part 1: notes are **plain text** (raw text
stored; links and phone numbers made tappable by an in-house detector; no markdown library). Part 2
**B**: one nullable foreign-key column per target (`day_id`, `item_id`, `stay_id`, at most one set,
enforced by a CHECK), plus `trip_id`. "Transport" interpretation: a note on a transport is stored as
a note on that transport's item (`item_id`); there is no separate transport column. The `place`
level is added in Phase 6.

## Consequences

- New sync entity `notes` (parents: trips, trip_days, itinerary_items, stays → needs ADR 0015's
  `parents: readonly string[]` registry change, which Phase 7 now implements first).
- Delete flows for items and stays gain a notes cascade on device and server.
- `travel-domain` skill updated (note targets, plain text).

## Amendment — 2026-12-13 (user decision, Phase 7b review)

Part 3, "A note create that targets a tombstoned item/stay is stored already tombstoned", is
replaced: such a note is **re-targeted to the trip and stored live** (`item_id`/`stay_id` = NULL),
the same rule as for a removed day. Reason (reviewer finding SF-2): when a user picks "restore with
my edits" for a note whose item or stay was deleted on another device, and the device has not yet
pulled that delete, the restored copy still names the deleted parent; under the old rule the server
stored it as a tombstone and the text the user chose to keep was silently lost (AGENTS rule 3).
The device also re-targets such a copy itself when it already knows the parent is gone. Cascades on
delete are unchanged: deleting an item, stay or trip still tombstones the notes that existed then.
