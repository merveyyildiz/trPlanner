# Phase 3 — Trips, destinations & days (local-first, basic sync)

**Prerequisites:** Phases 0–2 complete.
**Agents:** architect, backend-engineer, mobile-engineer, product-ux, qa-engineer, reviewer.
**Skills:** travel-domain, offline-sync, database-conventions, datetime-timezones.

## Why this phase includes sync

Offline-first cannot be retrofitted cheaply. From the first domain entity, writes go to SQLite +
outbox and sync through push/pull. This phase builds the **happy path** of the sync engine;
Phase 4 makes it robust.

## Goal

Users create, edit and delete trips with destinations; days are generated; trips list shows upcoming
and past; a first trip overview exists — all working offline and syncing when online.

## In scope

- Postgres + SQLite tables: `trips`, `destinations`, `trip_days` (+ sync columns, constraints).
- Server: module services for trips/destinations/days; `POST /v1/sync/push` and
  `GET /v1/sync/pull` supporting these entities (idempotency table, version check, per-user
  `server_seq`); `GET /v1/trips`, `GET /v1/trips/:id` read endpoints.
- Mobile: local repositories, mutations (row + outbox in one transaction), sync engine happy path
  (push then pull, triggers: start, foreground, debounce after write, pull-to-refresh), sync
  status indicator.
- Day generation from dates; date-range edit flow with the "removed days contain items" rule
  (no items yet, but implement the guard).
- Screens: trips list (upcoming/past sections, computed in trip TZ), create/edit trip form
  (name, destinations with timezone, dates), trip overview v1 (name, destinations, dates, day count,
  day list), delete with confirmation.
- Tests: shared day generation, upcoming/past computation; API sync push/pull + ownership;
  mobile mutation → outbox; E2E journey 1.

## Out of scope

Conflict resolution UI, retries/backoff policies beyond a simple retry (Phase 4), itinerary items,
places, notes, reminders.

## Exit criteria

- [ ] Create trip offline → visible immediately → goes online → present on server (verified via API).
- [ ] Trip created on server (e.g. second device / API) appears on device after pull.
- [ ] Push replay is idempotent (test). Stale version is detected as conflict (test; UI later).
- [ ] Days generated correctly for 1-day, 30-day and DST-spanning trips (tests).
- [ ] Upcoming/past uses trip timezone (test with device TZ ≠ trip TZ).
- [ ] Cross-user push/pull isolation (tests).
- [ ] Screens handle loading/empty/error/offline; a11y checklist met.
- [ ] `pnpm check` passes; E2E journey 1 passes; reviewer APPROVE.
