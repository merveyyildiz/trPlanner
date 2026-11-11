---
name: testing-strategy
description: trPlanner testing strategy and tooling — what to test at each layer (shared domain logic, API integration with real PostgreSQL, sync, mobile components/hooks, Maestro E2E), naming, fixtures, the standard check commands, and mandatory edge-case matrices. Use before writing or reviewing tests and when running checks.
---

# Testing strategy

## Layers and tools

| Layer               | Tool                                                                                 | What                                                                                                                                                                          | Where                           |
| ------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Shared domain logic | Vitest                                                                               | time conversions, ordering (fractional keys), reminder computation, merge logic, validation schemas                                                                           | `packages/shared/**/*.test.ts`  |
| API integration     | Vitest + `app.inject()` + real PostgreSQL (Testcontainers or docker-compose test DB) | every endpoint, auth, ownership, sync push/pull, migrations apply cleanly                                                                                                     | `apps/api/test/**`              |
| Mobile logic        | jest-expo                                                                            | local repositories (expo-sqlite in tests via the SQLite mock or an in-memory adapter decided in Phase 0), sync engine with fake API, notification reconcile with fake adapter | `apps/mobile/src/**/*.test.ts`  |
| Mobile components   | React Native Testing Library                                                         | non-trivial components/hooks: states, a11y labels, interactions                                                                                                               | `apps/mobile/src/**/*.test.tsx` |
| E2E                 | Maestro                                                                              | critical journeys on a dev build                                                                                                                                              | `apps/mobile/.maestro/*.yaml`   |

Testing pyramid: most tests in shared + API integration; fewer component tests; a handful of E2E
flows for the journeys that matter most.

## Standard commands (defined in Phase 0 in the root package.json)

```
pnpm typecheck      # tsc --noEmit across workspaces
pnpm lint           # eslint
pnpm format:check   # prettier --check
pnpm test           # all unit/integration tests
pnpm test:api       # API integration (needs Postgres)
pnpm test:mobile    # jest-expo
pnpm e2e            # maestro test apps/mobile/.maestro (needs a running dev build)
pnpm check          # typecheck + lint + format:check + test
```

## Rules

- Test behaviour through public interfaces; avoid asserting implementation details.
- Name tests as specifications: `it('rejects an end date before the start date')`.
- Factories for test data (`makeTrip({ ... })`) — no shared mutable fixtures between tests.
- API tests create their own users; each test isolated (transaction rollback or truncate).
- No network in unit/component tests; fake the API client at its boundary.
- Freeze time with fake timers / injected clock (`now()` parameter) — never depend on the real
  current date. Domain functions accept `now` as an argument.
- Run time-related tests under a non-UTC `TZ` (e.g. `TZ=America/Los_Angeles`) in at least one CI
  job.
- Bug fix = failing test first.
- Never `.skip`, delete or loosen tests to get green. If a test is wrong, explain why in the report.

## Mandatory matrices

- **Time:** see `datetime-timezones` → Required test matrix.
- **Sync:** see `offline-sync` → Required tests.
- **Ownership:** for every endpoint touching user data, user B → 404 on user A's resource.
- **Optional fields:** items with only a title; with time but no location; with location but no
  time.
- **UI states:** loading / empty / error rendered for each new data screen.
- **Accessibility:** new interactive components expose role + label (RNTL `getByRole`/`getByLabelText`
  queries prove it).

## Critical E2E journeys (added as features land)

1. Register → create trip → days generated → open day.
2. Add item with time → appears in timeline in order → reorder by drag → move to another day.
3. Airplane mode → edit item → back online → change synced (verify via second device/API).
4. Add flight across timezones → correct local times and duration displayed.
5. Set reminder → notification scheduled (inspect via debug screen in dev builds).
