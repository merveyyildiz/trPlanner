# Phase 7 — Transportation, accommodation, food & notes

**Prerequisites:** Phase 5 complete. (Changed 2026-11-20 by user decision: Phase 6 — places & maps — is
postponed until after Phase 8. Two items that need places move to Phase 6: linking a meal to a
place, and notes at the `place` level. Phase 7 builds notes at five levels: trip, day, item,
transport, stay. Phase 7 also starts with the Maestro setup and the Phase 5 journey 2.)
**Agents:** architect, product-ux, backend-engineer, mobile-engineer, qa-engineer, reviewer.
**Skills:** travel-domain, datetime-timezones, mobile-ui-craft, offline-sync.

## Goal

The practical travel details: flights/trains/buses with correct cross-timezone times, hotel stays
spanning days, restaurant/cafe/meal entries with reservations, and notes at every level. Trip
overview becomes complete.

## Decisions to make

1. Transport form design per mode (which fields shown for flight vs train vs bus).
2. Airport/station input: free text + optional code (no external airport DB unless ADR approves a
   bundled static dataset).
3. Notes format: plain text vs light markdown.

## In scope

- Tables: `transport` (1:1 with item), `stays` (+ `stay_event` items), `meal_details`, `notes`
  (polymorphic target), all in sync registry.
- Transport: forms per mode, departure/arrival with separate timezones, duration across zones,
  "+1" indicators, derived arrival row on arrival day, copyable booking refs.
- Stays: create/edit, check-in/out items on the right days, "staying at" context on in-between days.
- Food: meal items with meal type, reservation time/ref, party size, website, estimated cost;
  linking to a place (restaurant/cafe/bakery categories).
- Notes: add/edit/delete on trip, day, item, place, transport, stay; pinned notes on overview.
- Trip overview complete: destinations, dates, day summaries, next upcoming events, accommodation
  and transport sections.
- Tests: transport time matrix from `datetime-timezones`, stay event generation, notes ownership,
  E2E journey 4.

## Out of scope

Reminders (Phase 8), expenses (Phase 9), flight status APIs (never without an ADR).

## Exit criteria

- [ ] IST→BUD flight and an overnight long-haul display correct local times, zones, duration, +1.
- [ ] Westbound "arrives before it departs" case displays correctly.
- [ ] Stay spanning 4 nights appears correctly on all relevant days, derived not duplicated.
- [ ] Notes CRUD at five levels (trip, day, item, transport, stay), synced, offline. (The sixth, `place`, is added in Phase 6.)
- [ ] Overview shows next upcoming events computed in correct zones.
- [ ] `pnpm check` + E2E journey 4 pass; reviewer APPROVE.
