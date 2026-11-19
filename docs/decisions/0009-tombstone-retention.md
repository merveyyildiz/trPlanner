# ADR 0009 — Tombstone retention policy

- **Status:** Accepted
- **Date:** 2026-11-18
- **Phase:** 4 — Sync robustness & conflict handling

## Context

Soft-deleted rows (tombstones) must remain in PostgreSQL long enough for every device to pull
them, otherwise a device that syncs after a purge would never learn the row was deleted and
would keep showing it. The phase spec says "document only" for the purge job (out of scope to
implement), but the retention policy itself affects schema design (e.g., whether we need a
`last_pulled_at` per device).

trPlanner is a single-user app (no collaboration in v1). A user typically has one or two devices.
The worst case is a device that is offline for weeks (e.g., a tablet left at home during a trip).

## Options

### Option A — 90-day retention, no device tracking

- Tombstones are kept for 90 days after `deleted_at`. A future cron job purges older ones.
- No per-device tracking needed; the 90-day window is generous enough that any real device
  will sync within that period.
- If a device does not sync for 90+ days, it must do a full re-sync (pull from cursor 0, which
  naturally handles missing rows because they will not appear).
- Pros: simple, no new tables, no per-device bookkeeping.
- Cons: a device offline for 90+ days silently loses the deletion signal. The full re-sync
  handles the data correctness, but the client must detect the gap (cursor points to a purged
  seq). Rows that were deleted locally and confirmed by the server still linger for 90 days.
- Cost: one future cron job. A `deleted_at` index for the purge query.

### Option B — 30-day retention with per-device cursor tracking

- Shorter retention (30 days) but the server tracks each device's last-pulled cursor.
- Purge only tombstones older than 30 days AND already pulled by all known devices.
- Pros: less storage waste; safe even for multi-device.
- Cons: requires a `devices` table and updating it on every pull; more complex purge query;
  a device that is never used again blocks purging forever (needs a device expiry policy too).
- Cost: new table, new tracking logic, more complex purge — overengineering for single-user v1.

### Option C — Never purge (defer entirely)

- Keep tombstones forever; revisit when storage becomes a concern.
- Pros: zero implementation, zero risk of data loss.
- Cons: table bloat over years; queries must always filter `deleted_at IS NULL`.
- Cost: none now, storage cost later (negligible for travel data volumes).

## Recommendation

**Option A (90 days).** Travel data volumes are small (a heavy user might delete hundreds of
rows per year). 90 days is generous for the realistic scenario. The purge job is out of scope
for Phase 4 (documented only). If we add multi-device tracking later, we can shorten the window.

**Why this matters:** without a stated policy, engineers might assume tombstones are permanent
or might purge them too aggressively, breaking sync for devices that were offline.

The client must handle the case where its cursor points to a purged range: if a pull returns
an empty page but the cursor is far behind the server's minimum seq, treat it as a signal to
do a full re-sync (clear local data, pull from 0). This is documented but not implemented in
Phase 4 (the purge job does not exist yet).

## Decision

**Option A — 90-day retention, no device tracking.** Tombstones kept 90 days. Purge job documented but not implemented. Partial indexes added for future purge queries.

## Consequences

- Document the 90-day policy in the offline-sync skill and in a code comment on the tombstone
  columns.
- Add a partial index `WHERE deleted_at IS NOT NULL` on each syncable table (for the future
  purge query).
- The client-side "stale cursor" detection is deferred until the purge job is implemented.
