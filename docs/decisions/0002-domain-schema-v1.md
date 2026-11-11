# ADR 0002 — Domain schema v1

- **Status:** Accepted
- **Date:** 2026-11-11
- **Deciders:** user (final), architect agent (proposal)
- **Decision:** User approved the domain model as defined in the `travel-domain` skill.

## Context

trPlanner needs a data model that supports trips with destinations, daily itineraries, places,
transport, accommodation, meals, notes and reminders. The model must work across PostgreSQL (server)
and SQLite (device), support offline creation with UUIDv7 primary keys, and carry sync metadata on
every row.

## Decision

Accept the entity model defined in `.claude/skills/travel-domain/SKILL.md` as the v1 schema:

- **Entities:** Trip, Destination, TripDay, ItineraryItem (discriminated by `kind`), Place,
  Transport, Stay, Note, Reminder.
- **ItineraryItem kinds:** `place`, `meal`, `transport`, `stay_event`, `activity`, `note`.
- **Kind-specific detail tables:** `meal_details`, `transport`, `stay_event` (1:1 by `item_id`).
- **Sync columns on every syncable table:** `id` (UUIDv7), `user_id`, `version`, `server_seq`,
  `created_at`, `updated_at`, `deleted_at`.
- **Ordering:** fractional index `sort_key` strings.
- **Time:** wall-clock local datetime + IANA zone (see ADR 0004).
- **Money:** integer minor units + ISO 4217 currency code.
- **Future entities** (not MVP): Expense, Document — model is open for them.

Tables are created incrementally in the phases that introduce each entity (Phase 3: trips,
destinations, days; Phase 5: itinerary items; Phase 6: places; Phase 7: transport, stays, notes;
Phase 8: reminders).

## Consequences

- Every row carries `user_id` (denormalised) for ownership checks and pull scope.
- Child entities below Trip also carry `trip_id` for the same reason.
- Kind-specific tables add joins but keep the core item table clean and syncable.
- Fractional index keys mean reordering touches one row, reducing sync conflicts.
