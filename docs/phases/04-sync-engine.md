# Phase 4 — Sync robustness & conflict handling

**Prerequisites:** Phase 3 complete.
**Agents:** architect (lead), mobile-engineer, backend-engineer, product-ux (conflict UX), qa-engineer, reviewer.
**Skills:** offline-sync, testing-strategy.

## Goal

Make sync trustworthy before more entities depend on it: conflicts, retries, failure states and
edge cases handled and tested, so every later phase only has to register its entities.

## Decisions to make

1. Conflict UX: where "Resolve" lives (banner → conflict sheet per record) and per-field presentation.
2. Tombstone retention policy on the server.
3. Outbox coalescing on/off (recommended on).

## In scope

- Client 3-way merge with auto-rebase for non-overlapping changes; `conflicts` table; resolve UI
  (keep mine / keep theirs per field); delete-vs-edit prompts.
- Retry with exponential backoff + jitter; permanent failure state; 401 → refresh → retry flow;
  single sync run mutex; connectivity (NetInfo) and AppState triggers; opportunistic background
  task (best effort).
- Pull pagination, cursor commit after local commit, pending rows not clobbered.
- Entity registry: a typed list of syncable entities (table, schema, parent ordering) so later
  phases add an entity in one place on both client and server.
- Logout with pending changes: warn + options.
- Dev-only sync debug screen (outbox contents, cursor, last errors, force sync).
- Tests: full `offline-sync` required test list; fault injection (network failure mid-push, crash
  between response and local commit).

## Out of scope

New domain entities; multi-user collaboration; server-side tombstone purge job (document only).

## Exit criteria

- [ ] Every test in `offline-sync` → Required tests exists and passes.
- [ ] Manual scenario: edit the same trip on two devices (or device + API) offline → both online →
      non-overlapping merged silently; overlapping shows resolve UI; no data lost.
- [ ] Airplane mode for 10 changes → reconnect → all synced in order, outbox empty.
- [ ] Server unreachable for >5 min → backoff observed, no tight loop (log/test).
- [ ] Adding a new entity requires changes only in the registry + its schema (documented in the skill).
- [ ] `pnpm check` passes; reviewer APPROVE with explicit sync-safety section.
