# ADR 0004 — Date/time library and DST gap policy

- **Status:** Accepted
- **Date:** 2026-11-11
- **Deciders:** user (final), architect agent (proposal)
- **Decision:** date-fns v4 + @date-fns/tz; DST gaps resolve forward with a UI notice.

## Context

trPlanner stores wall-clock event times with IANA timezones. It needs a library for timezone
conversions, duration calculations, and date arithmetic. DST transitions create invalid times (gaps)
and ambiguous times (overlaps) that the app must handle deterministically.

## Options considered

### Date library

| Option                         | Pros                                                                                      | Cons                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **date-fns v4 + @date-fns/tz** | Tree-shakable (~12KB gzipped used), functional API, Hermes-compatible, active maintenance | No DateTime class (functional style only)                       |
| Luxon                          | Rich DateTime class, built-in timezone support                                            | Not tree-shakable (~23KB full), class-based API, heavier bundle |

### DST gap policy

| Option                       | Pros                                   | Cons                                                    |
| ---------------------------- | -------------------------------------- | ------------------------------------------------------- |
| **Resolve forward + notice** | User's plan is preserved, non-blocking | Time silently changes (mitigated by notice)             |
| Reject + require correction  | Strict, no silent changes              | Blocks the user, confusing for non-technical travellers |

## Decision

1. **date-fns v4 + @date-fns/tz** — lighter, tree-shakable, functional style aligns with the
   project's preference for pure functions in `packages/shared`.
2. **DST gap: resolve forward** — `02:30` during a spring-forward gap becomes `03:30`. The
   `toInstant` function returns `{ instant, wasAdjusted: true }` so the UI can show a small notice.
3. **DST overlap: earlier occurrence** — ambiguous times resolve to the earlier (pre-fall-back)
   occurrence; documented.

All timezone conversions live in `packages/shared/src/time/`. Nothing else touches tz directly.

## Consequences

- Every use of date-fns must import individual functions (no global import).
- The `wasAdjusted` flag must be surfaced in the UI wherever the user enters a time.
- Tests must cover the DST matrix defined in the `datetime-timezones` skill.
