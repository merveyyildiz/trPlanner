# Phase 5 — Daily itinerary & timeline

**Prerequisites:** Phase 4 complete.
**Agents:** product-ux (lead for interaction spec), architect, mobile-engineer, backend-engineer, qa-engineer, reviewer.
**Skills:** travel-domain, datetime-timezones, mobile-ui-craft, expo-react-native, offline-sync.

## Goal

Each day has a timeline the user can fill, reorder by drag and drop, and move items between days —
smooth on a mid-range Android phone, accessible, and offline.

## Decisions to make

1. Drag-and-drop library (spike 2 options for scroll+drag behaviour on Android; or custom with
   Gesture Handler + Reanimated). Record ADR.
2. Rules when a timed item is dragged to a position inconsistent with its time (recommended: offer
   "Keep time" vs "Clear time"; never change other items).
3. How untimed items render among timed ones (inline at their sort position, visually distinct).
4. Move-to-day interaction (action sheet with day picker; drag across days is optional/stretch).

## In scope

- Tables: `itinerary_items` (generic fields; kinds `activity` and `note` fully usable; `place`,
  `meal`, `transport`, `stay_event` kinds reserved for later phases), registered in sync.
- Fractional `sort_key` helpers in shared (with tests).
- Day screen: timeline (time column, duration, gaps, overlaps indicated), untimed items, item detail
  sheet, add/edit item form (title, description, start/end time or duration, location text, cost,
  booking info), delete, reorder via drag (long-press), move to another day, unscheduled "ideas" list
  for the trip.
- Day header with date in day TZ, day title, quick add.
- Accessibility alternatives for drag (move up/down/to day actions).
- Tests: ordering, chronology helpers, move-day time preservation; component tests; E2E journey 2.

## Out of scope

Maps and place search (Phase 6), meal/transport/stay specifics (Phase 7), reminders (Phase 8), notes
as separate entities (Phase 7).

## Exit criteria

- [ ] Reorder by drag works while the list scrolls (auto-scroll at edges) on Android and iOS; 60fps
      on a mid-range Android device during drag (profiled, noted in report).
- [ ] Reorder updates only the moved item's `sort_key` (test) and syncs.
- [ ] Moving an item to another day keeps wall-clock time, updates date part (test).
- [ ] Untimed, partially timed and overlapping items render correctly (tests + gallery).
- [ ] VoiceOver/TalkBack can reorder via actions.
- [ ] Offline edits sync; `pnpm check` + E2E journey 2 pass; reviewer APPROVE.
