# ADR 0013 — Timezone derived from the destination city (no manual timezone input)

- **Status:** Accepted
- **Date:** 2026-11-19
- **Phase:** 5 — Daily itinerary & timeline (user-requested scope addition)

## Context

The trip create/edit screen (Phase 3) asks the user to type or pick an IANA timezone
("Saat dilimi"). The user finds this unnecessary: the timezone should follow the place being
visited. Timezones are still required in the data (AGENTS rule 5): every day and item carries an
IANA zone, and the device zone must never be assumed to be the trip zone.

Item forms in Phase 5 have no timezone input either; an item always uses its day's zone
(ADR 0012).

## Options

### Option A — Pick the destination city from a built-in offline list

- The trip form gets a "Nereye?" field. The user picks a city from a curated list bundled in
  `packages/shared` (city name in Turkish/English, ISO country code, IANA zone).
- The trip's `primary_timezone` and the first destination (name, country code, zone) come from the
  chosen city. Days get the zone as today.
- Pros: correct times even when planning from home; works offline; no dependency.
- Cons: a curated list must be maintained; small towns may be missing (the user picks the nearest
  listed city). Phase 6 place search can later supply the zone from coordinates.

### Option B — Use the device timezone silently

- Pros: trivial. Cons: violates AGENTS rule 5 — planning a Tokyo trip in Istanbul stores Istanbul
  times.

### Option C — Device zone now, city in Phase 6

- Pros: small change now. Cons: wrong times for foreign trips until Phase 6.

## Decision

User choice (2026-11-19): **"Gidilen şehirden" — Option A.** Remove the timezone field from the
trip form; the user picks the destination city from a bundled offline list and the zone is
derived from it. Items never ask for a zone; they use the day's zone.

## Consequences

- New pure data module `packages/shared/src/domain/cities.ts` (curated list + search helper,
  diacritic-insensitive, Turkish-aware) with tests that every zone is a valid IANA zone.
- Trip create/edit form: "Saat dilimi" field and suggestion chips are removed; a city search field
  replaces them. Creating a trip also creates its first destination from the chosen city.
- Existing trips keep their stored zone; editing shows the current destination city if known.
- No server contract change: `primary_timezone` and destination fields already exist.
- Phase 6 place search may set zones from coordinates; this list stays as the offline fallback.
