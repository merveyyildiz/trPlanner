---
name: maps
description: Map integration and map UX for trPlanner — react-native-maps setup and API keys, the daily map driven by the same itinerary records as the timeline, marker/list two-way selection, ordered route display, place search through the backend proxy, location permissions, and loading/empty/error states. Use for any map, marker, place-search or location work.
---

# Maps

## Setup

- Library per ADR 0001: `react-native-maps` (Apple Maps on iOS, Google Maps on Android; Google Maps
  on Android needs an API key restricted to the app's package + SHA-1, set via the config plugin in
  `app.config.ts`, value from env). Requires a dev build.
- Offline tiles are **out of scope** for v1. When offline, the map shows cached tiles if the OS has
  them, plus a clear "Map needs internet — your plan is still available in the list" state.
  Never block the day view because the map failed.

## Single source of truth

- Markers are **derived** from the day's itinerary items (`useDayItems(dayId)`) that have a
  location (linked `place` coords or item `lat/lng`). There is no separate "markers" store.
- Adding a place from the map = creating a Place + an ItineraryItem through the same mutation
  functions the timeline uses. Removing a marker = removing/unscheduling that item (ask which).
- Marker numbering follows the user's `sort_key` order (1, 2, 3…), matching the timeline.
- Items without a location appear in the list with a "No location" hint, never silently missing.

## Selection model (two-way linking)

- One piece of UI state: `selectedItemId` (Zustand store scoped to the day screen).
- Tap marker → set `selectedItemId` → list/sheet scrolls to the item and highlights it.
- Tap item in list → set `selectedItemId` → map animates (`animateToRegion`/`animateCamera`) to the
  marker and highlights it (larger, accent colour, raised z-index).
- Deselect on map background tap. Keep selection across list/map toggles.

## Layout patterns

- Day screen: map on top with a draggable bottom sheet containing the day's list (snap points:
  peek / half / full). Or a map/list toggle on small screens — decide in Phase 6 with `product-ux`.
- Fit-to-markers on open (`fitToCoordinates` with edge padding accounting for the sheet height).
- Ordered route: a simple polyline connecting markers in order (straight lines; no routing API in
  v1 unless an ADR adds one). Label clearly that it's the order, not a route.
- Clustering only if real usage shows dense markers (premature otherwise).
- Custom markers: kind colour + icon + order number; keep marker views light (tracksViewChanges
  false after first render on Android to avoid perf issues).

## Place search

- Mobile calls `GET /v1/places/search?q=&lat=&lng=` (our backend proxy), debounced (300 ms), min 2
  chars, cancellable (AbortController), via TanStack Query (online-only feature).
- Results show name, address, category. Selecting one creates a Place with provider ref and
  coordinates; the user picks the day (default: the day being viewed) and optional time.
- Offline: search disabled with explanation; user can still add a place manually (name + optional
  address, no coords) and attach a location later.
- Show provider attribution if the provider's terms require it.

## Location permission

- Not required to plan. Request only when the user taps "Show my location" or "Search near me".
  Foreground "when in use" only. Handle denied/blocked with a Settings link.

## States

Loading (map placeholder with the list already usable), empty day (no located items: centre on the
day's destination or trip destination; empty message with "Search places"), error (map failed to
load: list still works), permission denied, offline.

## Tests

- Pure function tests: markers derived from items (ordering, items without coords excluded,
  numbering), region fitting helper.
- Component tests: selecting an item sets selection; marker press handler sets selection.
- Manual/E2E: open day map, tap marker → list highlight; add place via search → appears in
  timeline and map.
