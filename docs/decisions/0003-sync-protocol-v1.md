# ADR 0003 — Sync protocol v1

- **Status:** Accepted
- **Date:** 2026-11-11
- **Deciders:** user (final), architect agent (proposal)
- **Decision:** User approved the sync protocol as defined in the `offline-sync` skill.

## Context

trPlanner is offline-first: the UI reads from SQLite, writes go to SQLite + an outbox, and sync
happens in the background. The protocol must handle idempotent push, cursor-based pull, and
3-way merge conflict resolution.

## Decision

Accept the protocol defined in `.claude/skills/offline-sync/SKILL.md`:

- **Local write:** SQLite row change + outbox entry in one transaction.
- **Push:** `POST /v1/sync/push` with `{ mutations: Mutation[] }` (batch ≤ 100). Each mutation
  carries `mutation_id` (idempotency), `base_version`, `base_snapshot`, `op` (create/update/delete),
  and a `patch` of changed fields.
- **Conflict detection:** by `version` mismatch. Resolution: 3-way field merge (base, mine, theirs).
  Auto-rebase if no field is truly contested; surface to user otherwise.
- **Cursor:** per-user `server_seq` via `user_sync_state` row lock (avoids out-of-order commit trap).
- **Pull:** `GET /v1/sync/pull?cursor=<seq>&limit=500`. Returns all tables, ordered by `server_seq`.
  Pending/conflict local rows are not clobbered.
- **Deletes:** tombstones (`deleted_at`), synced like updates.
- **Retries:** exponential backoff + jitter; 401 → refresh once; `rejected` → permanent error.
- **Triggers:** app start, foreground, connectivity regained, debounced after writes, pull-to-refresh.

## Consequences

- We own the sync protocol — thorough testing is required (Phase 3–4 exit criteria).
- `processed_mutations` table on the server is needed for idempotency.
- The outbox stores `base_snapshot` which adds storage but enables true 3-way merge.
- Per-user `server_seq` serialises one user's writes (fine for single-user data volume).
