# Phase 6 — Places & daily map

**Prerequisites:** Phase 5 complete. (Order changed 2026-11-20 by user decision: this phase now runs
after Phase 8. Also in scope when it runs: link a meal (Phase 7) to a place, and add `place` as a
notes level. Planning is already done: ADRs 0014/0015 and `docs/design/screens/day-map.md`.)
**Agents:** architect (provider ADR), product-ux, backend-engineer (search proxy), mobile-engineer, qa-engineer, reviewer.
**Skills:** maps, travel-domain, api-design, mobile-ui-craft.

## Goal

Users save places, schedule them into days, and see each day on a map that is the same data as the
timeline, with two-way selection and place search.

## Decisions to make

1. Places search provider (cost, free tier, terms on caching/attribution, coverage) — ADR.
2. Day screen layout: map + bottom sheet vs map/list toggle.
3. Android Google Maps key setup and restriction approach.

## In scope

- Table `places` (+ `itinerary_items.place_id` and coords usage), registered in sync.
- Backend `GET /v1/places/search` proxy with provider adapter, rate limit, short cache; tests with
  a fake provider.
- Mobile: react-native-maps config, day map (derived markers, numbering by order, kind styling,
  ordered polyline), two-way selection, fit-to-markers, search sheet (debounced, online-only),
  add place to day / to ideas, remove from day, saved places list per trip, manual place entry
  offline, location permission flow ("my location"), all map states.
- Tests: marker derivation, selection store, search proxy, ownership.

## Out of scope

Offline map tiles, routing/directions, clustering, global (cross-trip) place library.

## Exit criteria

- [ ] Map markers and timeline show the same items in the same order; editing an item updates both.
- [ ] Tap marker ↔ highlight list item, both directions.
- [ ] Search → add → appears on map and timeline; works offline via manual entry (no coords).
- [ ] Map failure/offline does not block the day's list.
- [ ] Location permission denied path works.
- [ ] No provider key shipped in the app for search (reviewer check).
- [ ] `pnpm check` passes; reviewer APPROVE.
