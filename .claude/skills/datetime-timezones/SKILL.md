---
name: datetime-timezones
description: Rules for dates, times and timezones in trPlanner — storing wall-clock times with IANA zones, trip days as calendar dates, cross-zone transport, DST gaps/overlaps, display, sorting, and the required test matrix. Use whenever code reads, stores, compares, formats or schedules anything time-related.
---

# Dates, times and timezones

The most common source of silent bugs in travel apps. Treat these rules as hard requirements.

## Three kinds of time — never mix them

| Kind                      | Example                                     | Store as (Postgres / SQLite)                                              | TS type                                  |
| ------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------- |
| **Calendar date**         | Trip day 2026-05-02                         | `date` / `TEXT 'YYYY-MM-DD'`                                              | `string` branded `IsoDate`               |
| **Wall-clock event time** | Breakfast 08:30 in Budapest                 | `start_local TEXT 'YYYY-MM-DDTHH:mm'` + `start_tz TEXT 'Europe/Budapest'` | `{ local: LocalDateTime; tz: IanaZone }` |
| **Instant**               | `created_at`, token expiry, sync timestamps | `timestamptz` / `TEXT ISO-8601 UTC 'Z'`                                   | `string` branded `IsoInstant`            |

Why wall-clock + zone for events (not UTC)? Users think in local time ("dinner at 19:30 in Rome").
If the user later changes the day's timezone, or tz rules change, the plan must still say 19:30.
The instant is **derived** when needed (sorting across zones, durations, notifications).

The server may store a derived `starts_at_utc timestamptz` for querying, recomputed whenever local
time or tz changes — never edited directly.

## Hard rules

1. Never use the device timezone as the trip's timezone. `new Date()` + `getHours()` style code on
   event times is a bug. The device zone is only for "what time is it for me right now".
2. Every wall-clock value travels with its IANA zone (`Europe/Istanbul`), never an offset (`+03:00`)
   and never an abbreviation (`CET`).
3. Do date math on **calendar dates** with date-only functions (add days to `IsoDate`), not by
   adding 86 400 000 ms to a `Date`.
4. Conversions live in one module: `packages/shared/src/time/` (`toInstant(local, tz)`,
   `fromInstant(instant, tz)`, `durationMinutes(a, b)`, `todayIn(tz)`, `addDays(date, n)`,
   `formatForDisplay(...)`). Nothing else touches tz conversion directly.
5. Display: show event times in **the event's own zone** by default ("Departs 10:15 IST time ·
   Arrives 11:05 Budapest time"). Indicate when that differs from the device zone (small zone label).
   Show day offsets ("+1") for arrivals on a later local date.
6. "Today", "upcoming", "past" are evaluated in the relevant trip/day timezone.

## DST and invalid times

- **Gap** (spring forward, e.g. 02:30 doesn't exist): reject at input with a clear message, or
  resolve forward (02:30 → 03:30) — choose one in Phase 0 and apply everywhere. Recommended:
  resolve forward + show a small notice.
- **Overlap** (fall back, 01:30 happens twice): resolve to the **earlier** occurrence; document it.
- Durations across DST use instants, so a 01:00→03:00 span on fall-back night is 3h.

## Sorting a day

Primary order is the user's `sort_key`. The "chronological view" sorts timed items by derived
instant, ties by `sort_key`; untimed items stay in their `sort_key` position relative to their
neighbours (see the timeline spec in Phase 5).

## Library notes

- Hermes supports `Intl.DateTimeFormat` with `timeZone`; verify the target SDK's Hermes build in
  Phase 0 with a spike test (format a date in `Asia/Kathmandu` and `America/St_Johns`).
- Use the library chosen in ADR 0001 (`date-fns` v4 + `@date-fns/tz`, or Luxon). Do not mix two.
- Validate IANA zone strings with `Intl.supportedValuesOf('timeZone')` where available, or by
  attempting a `DateTimeFormat` construction.

## Required test matrix (any change to time logic)

- Device TZ `America/Los_Angeles`, trip TZ `Europe/Istanbul` (device ≠ trip).
- Flight `Europe/Istanbul` 22:30 → `Europe/Budapest` 23:10 same date; and an overnight +1 arrival.
- Westbound arrival "before" departure locally (`Europe/London` 10:00 → `America/New_York` 12:30).
- DST gap: `Europe/Berlin` last Sunday of March 02:30. DST overlap: last Sunday of October 02:30.
- Half-hour / 45-min zones: `Asia/Kolkata`, `Asia/Kathmandu`.
- Date line: `Pacific/Auckland` ↔ `Pacific/Honolulu`.
- Midnight boundaries: item at 23:59 and 00:00.
- Run unit tests with `TZ` env var set to a non-UTC zone at least once in CI to catch hidden
  device-TZ dependence.
