---
name: offline-sync
description: trPlanner's offline-first architecture and sync protocol — local SQLite writes with an outbox, idempotent versioned push, cursor-based pull, 3-way merge conflict handling, tombstones, retries, sync triggers and the required sync tests. Use whenever code writes domain data on the device, touches the outbox/sync engine, or implements sync endpoints.
---

# Offline-first & sync

## Model

- **Server (PostgreSQL)** is the source of truth. **Device (SQLite)** holds a replica of the user's
  data plus an **outbox** of local changes not yet acknowledged.
- The UI renders from SQLite only. A write is visible immediately; sync happens in the background.
- Scope: one user's data. No multi-user collaboration in v1 (if added later → new ADR; the
  protocol below would need per-trip membership and fan-out).

## Columns on every syncable table (both DBs)

| Column                   | Purpose                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id` UUIDv7              | Created on device; same id on server.                                                                                                                 |
| `user_id`                | Ownership + pull scope.                                                                                                                               |
| `version` int            | Server-assigned, +1 on every accepted change. Local rows store the last server version seen (`0` = never synced).                                     |
| `server_seq` bigint      | Per-user change cursor, set by the server on every change (incl. deletes).                                                                            |
| `updated_at` timestamptz | Informational; **never** used for conflict decisions (device clocks lie).                                                                             |
| `deleted_at`             | Tombstone. Rows are soft-deleted so deletes sync. Server may purge tombstones older than N days once all known devices have pulled past them (later). |

Local-only columns (SQLite): `sync_state` (`synced` \| `pending` \| `conflict`).

## Outbox (SQLite table `outbox`)

`mutation_id` (UUIDv7, idempotency key), `entity` (table name), `entity_id`, `op` (`create` \|
`update` \| `delete`), `patch` (JSON of changed fields only), `base_version` (version the edit was
made against), `base_snapshot` (JSON of the changed fields' values at base — for 3-way merge),
`created_at`, `attempts`, `next_attempt_at`, `last_error`, `status` (`pending` \| `in_flight` \|
`failed_permanent`).

**Local write = one SQLite transaction:** update the row, set `sync_state = 'pending'`, insert the
outbox entry. Consecutive updates to the same entity while still `pending` may be **coalesced**
into one entry (merge patches, keep the earliest `base_version`/`base_snapshot`).

Order matters: parent before child (trip → day → item). Push in `created_at` order; the server
must accept a batch where a child references a parent created earlier in the same batch.

## Push — `POST /v1/sync/push`

Request: `{ mutations: Mutation[] }` (batch ≤ 100). For each mutation the server, inside one
transaction **per mutation** (so one bad mutation doesn't block the rest):

1. **Idempotency:** if `mutation_id` is in `processed_mutations` (user_id, mutation_id, result),
   return the stored result. (Network retries are safe.)
2. **Authorisation:** entity must belong to session user (or, for create, its parent must).
3. **Validation:** Zod + domain rules (same service functions as REST).
4. **Version check:**
   - `create`: insert with `version = 1`. Existing id → treat as idempotent replay if same user.
   - `update`/`delete`: if `base_version == current.version` → apply. Else → **conflict**.
5. On apply: bump `version`, assign `server_seq` (see cursor), record in `processed_mutations`.

Per-mutation result: `applied { version, server_seq }` \| `conflict { current }` \|
`rejected { code, message }` (validation/permission — permanent, not retried).

## Cursor (`server_seq`) — avoid the out-of-order commit trap

A global sequence can commit out of order across concurrent transactions, making a pull skip rows.
Instead: lock the user's sync row (`SELECT … FROM user_sync_state WHERE user_id = $1 FOR UPDATE`),
increment its `last_seq`, use that as `server_seq`. Per-user writes are serialised, so a user's
`server_seq` values commit in order. Fine for single-user data volume.

## Pull — `GET /v1/sync/pull?cursor=<seq>&limit=500`

Returns all rows (including tombstones) for the user with `server_seq > cursor`, ordered by
`server_seq`, across all syncable tables, plus `next_cursor` and `has_more`. The client:

- Upserts each row **unless** the local row is `pending`/`conflict` (don't clobber unsent edits;
  the pending mutation's push will resolve it).
- Applies tombstones (marks deleted; UI hides).
- Stores the cursor only after the page is committed locally.
  First sync after login = pull from `0`.

## Conflict handling (3-way merge on the client)

On `conflict { current }` the client has: **base** (`base_snapshot`), **mine** (`patch`),
**theirs** (`current`).

- For each field in my patch: if `theirs[field] == base[field]` → server didn't touch it → keep
  mine. If `theirs[field] == mine[field]` → no conflict.
- If no field is truly contested → rebase: new mutation with `base_version = current.version`,
  same patch → push again. (Automatic, invisible to the user.)
- If any field is contested (both changed it differently) → mark row `conflict`, apply `theirs`
  locally, keep my values in a `conflicts` table, and show a non-blocking "Resolve" affordance:
  _keep mine_ / _keep theirs_ per field. Never drop either silently.
- **Delete vs edit:** remote delete + local edit → ask the user (restore with my edits / discard).
  Local delete + remote edit → ask (delete anyway / keep updated).
- **Ordering (`sort_key`)** conflicts: last one wins _is acceptable_ for `sort_key` alone (it is a
  presentation field and fractional keys rarely collide); document it, don't prompt.

## Retries and errors

- Network / 5xx / timeout → retry with exponential backoff + jitter (e.g. 2s, 4s, 8s … cap 5 min).
- 401 → refresh token once, then retry; if refresh fails → stop sync, keep outbox, ask to log in.
  **Never clear the outbox on logout without warning** if it has pending entries.
- `rejected` → `failed_permanent`, row `sync_state = 'conflict'`-like error state, surface to user.
- A mutation is removed from the outbox only after its `applied` result is committed locally
  (row `version`/`server_seq` updated, `sync_state = 'synced'` if no newer pending entry).

## Triggers

App start, app foreground (AppState), connectivity regained (NetInfo), 2s after the last local
write (debounced), pull-to-refresh, and opportunistic background (`expo-background-task`, best
effort — never relied on). Only one sync run at a time (mutex).

## UI contract

- A global sync indicator: `synced` · `syncing` · `offline (N changes waiting)` · `needs attention`.
- Never block the user for sync. Never show a spinner over trip data that is already local.
- Online-only features (place search, password reset) show a clear offline message.

## Required tests

- Replay the same push twice → second returns stored results, no double apply.
- Update with stale `base_version` → conflict; non-overlapping fields auto-rebase; overlapping →
  conflict state.
- Delete vs edit both directions.
- Child created in same batch as parent.
- Pull pagination across `has_more`; tombstones applied; pending local rows not clobbered.
- Crash between push response and local commit → replay is idempotent.
- Cross-user: pushing a mutation for another user's entity → `rejected` (not found).
