---
description: Run typecheck, lint, format check and tests (optionally API, mobile or E2E only) and report results truthfully with failure analysis. Does not modify code.
argument-hint: '[all | api | mobile | shared | e2e] (default: all)'
---

# Run checks

Scope: $ARGUMENTS (default `all`).

1. Read the root `package.json` scripts (defined in Phase 0; see `testing-strategy`). If they don't
   exist yet, say so and list which checks _can_ run (e.g. `tsc` in a package) — do not invent scripts.
2. Run, in order, stopping only on environment errors (missing Docker/DB, no device for E2E):
   - `all`: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm test:api`,
     `pnpm test:mobile`. (E2E only when explicitly requested.)
   - `api` / `mobile` / `shared`: the filtered equivalents (`pnpm --filter <pkg> ...`).
   - `e2e`: `pnpm e2e` (requires a running dev build + emulator/device; check first).
3. Do not fix anything. Do not skip or re-run flaky tests silently — report flakiness.

Output:

```
## Result     PASS | FAIL | BLOCKED (environment)
| check | result | duration |
## Failures   (per failure: test/file:line, error excerpt, most likely cause, owning agent)
## Environment issues (what's missing and how to fix it on Windows)
```
