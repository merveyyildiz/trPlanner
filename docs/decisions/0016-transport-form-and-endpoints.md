# ADR 0016 — Transport: fields per mode and airport/station input

- **Status:** Accepted
- **Date:** 2026-11-20
- **Phase:** 7 — Transportation, accommodation, food & notes

## Context

Phase 7 spec decisions #1 (form per mode) and #2 (airport/station input: free text + optional
code; no external airport DB unless an ADR approves a bundled static dataset). Constraints:

- AGENTS rule 5: departure and arrival each carry an IANA zone. ADR 0013 (accepted): the user never
  types a zone; zones come from the bundled city list (`packages/shared/src/domain/cities.ts`,
  ~350 curated cities, offline).
- ADR 0018 (proposed) stores departure/arrival time on the item (`start_*` / `end_*`) and the
  mode-specific fields in a 1:1 `transport` row. This ADR only decides which fields exist and how
  endpoints are entered.
- No flight-status or airport APIs (spec "Out of scope"; no runtime network for trip data).

## Part 1 — Fields per mode (decision #1)

One `transport` table holds the superset; a pure config in `packages/shared`
(`TRANSPORT_FIELDS_BY_MODE`) says which fields each mode's form and detail view show.

| Field (column)          | flight                                                                                                 | train        | bus      | ferry       | car                | other   |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | ------------ | -------- | ----------- | ------------------ | ------- |
| `carrier`               | Airline                                                                                                | Operator     | Company  | Company     | Rental company     | Carrier |
| `number`                | Flight no.                                                                                             | Train no.    | Line/no. | —           | —                  | —       |
| `from_name` / `to_name` | Airport/city                                                                                           | Station      | Stop     | Port        | Pick-up / drop-off | From/to |
| `from_code` / `to_code` | IATA (3 letters)                                                                                       | Station code | —        | —           | —                  | —       |
| `terminal`, `gate`      | yes                                                                                                    | —            | —        | —           | —                  | —       |
| `platform`, `coach`     | —                                                                                                      | yes          | —        | —           | —                  | —       |
| `seat`                  | yes                                                                                                    | yes          | yes      | yes (cabin) | —                  | yes     |
| Common (on the item)    | title, departure date/time + city, arrival date/time + city, booking ref (copyable), booking URL, cost |

Rules:

- Server validation is **mode-independent** (every field optional for every mode). Switching mode
  hides fields but keeps their values, so a mis-tap never destroys data; the detail view shows
  only the current mode's fields. Why this matters: a mode-dependent server rule would turn an
  offline mode change into a permanent `rejected` mutation.
- Codes: `^[A-Z0-9]{2,8}$` (UI upper-cases). The form hints "3 letters" for flights but does not
  block; a typo must not make a booking unsaveable.
- `platform` is added to ADR 0002's field list (trains need it; reusing `gate` would be confusing).
  The domain field `transport.notes` is **dropped**: notes are the Notes entity (ADR 0017), one
  source of truth.
- Endpoint coordinates: not added (no writer until Phase 6; same reasoning as ADR 0015 Part 2).

Alternatives rejected: per-mode tables (6 sync entities for one concept — overengineering);
a `details jsonb` column (3-way merge works per top-level field, so any two edits inside the JSON
would conflict; AGENTS §7 "jsonb sparingly").

## Part 2 — Airport/station input (decision #2)

### Option A — Free text name + optional code; zone from the city list (recommended)

- `from_name`/`to_name` free text, `from_code`/`to_code` optional text. Each endpoint has a
  city field using the existing `searchCities()`; picking a city sets that end's zone (and
  pre-fills the name if empty). Departure city defaults to the departure day's zone city;
  arrival city has no default (empty arrival time = no arrival zone needed).
- Pros: zero new data, works for airports, stations, ports and car rental desks alike; consistent
  with ADR 0013. Cons: typing "BUD" does not auto-fill Budapest; user picks the city once.
- Cost: none beyond form work.

### Option B — Bundle a static airport dataset (IATA → name, city, IANA zone)

- E.g. a few thousand airports generated at build time from an open dataset into
  `packages/shared`. Typing a code fills name and zone.
- Pros: faster flight entry. Cons: licence/attribution review, 100–500 KB of data in the bundle,
  a regeneration script to maintain, Turkish names missing, covers flights only (stations/ports
  still need Option A). Real but modest UX gain.

### Option C — Add IATA codes to the curated city list

- Add `airports?: string[]` to ~100 major cities in `cities.ts` (IST, SAW → Istanbul). Typing a
  code in the city search finds the city.
- Pros: tiny, no licence issue, no new file. Cons: hand-curated, incomplete by design.

### Option D — Online airport lookup API

- Rejected: needs network while planning offline, adds a third-party dependency and key; spec
  forbids an external airport DB without an ADR and there is no need for one.

## Recommendation

Part 1 as specified. Part 2 **Option A**. The zone is the only thing correctness depends on and
the city picker already provides it offline; the code is reference text the traveller copies
from their ticket. Revisit with Option C (cheap) if entering flights feels slow in real use;
Option B only if many flights to small airports make the city list insufficient.

## Decision

User choice (2026-11-21): **Accepted as recommended.** One `transport` form with a per-mode field
config in shared code (rare fields under "Diğer ayrıntılar"). Airport/station input is **Option A**:
free-text name + optional code, with the timezone coming from a separate city field (the ADR 0013
city list), never a raw timezone picker. The arrival date is chosen as −1 / Aynı gün / +1 / +2. No
bundled airport dataset and no online lookup.

## Consequences

- `packages/shared`: `TransportMode`, `TRANSPORT_FIELDS_BY_MODE`, field validators.
- Mobile: one `TransportForm` driven by the mode config (not six forms); reuses the city search
  component from the trip form.
- `travel-domain` skill updated (drop `transport.notes`, add `platform`) in the same change.
