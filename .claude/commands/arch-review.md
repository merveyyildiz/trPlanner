---
description: Architecture review of the codebase against AGENTS.md conventions and accepted ADRs — layering, module boundaries, offline-first data flow, shared contracts, dependency hygiene, and overengineering. Produces findings and optional ADR proposals; changes no code.
argument-hint: '[optional area, e.g. sync | api | mobile data layer]'
---

# Architecture review

Focus: $ARGUMENTS (default: whole codebase).

Delegate to the `architect` agent with these checks:

1. **Layering:** API routes → services → repositories; no DB access from routes; no HTTP in services.
   Mobile screens thin; data via feature hooks; UI reads SQLite, not the network, for trip data.
2. **Module boundaries:** no cross-module table access; shared code only in `packages/shared`.
3. **Contracts:** request/response shapes only from `packages/shared`; no duplicated types.
4. **Offline-first integrity:** every domain write path = local transaction + outbox; all syncable
   entities registered; nothing bypasses sync.
5. **Time handling:** all tz logic in `packages/shared/src/time`; no device-TZ assumptions.
6. **Dependencies:** list runtime dependencies per app; flag any not justified by an ADR, any
   duplicates (two date libs, two state libs), any AI SDK (BLOCKING).
7. **Simplicity:** abstractions with a single implementation, unused generality, dead code.
8. **ADR drift:** code that contradicts an accepted ADR.

Output: the architect's format, plus a table `| area | finding | severity | recommendation |`.
For significant changes, the architect drafts a **Proposed** ADR; nothing is implemented without
user approval.
