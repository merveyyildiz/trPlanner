# Phase 8 — Notifications & reminders

**Prerequisites:** Phase 7 complete.
**Agents:** architect (platform ADR), product-ux, mobile-engineer, backend-engineer (table + sync), qa-engineer, reviewer.
**Skills:** notifications-reminders, datetime-timezones, offline-sync.

## Goal

Reliable local reminders for flights, trains, reservations, check-ins and activities, correct
across timezones and DST, never duplicated, correctly rescheduled and cancelled.

## Decisions to make

1. Android exact alarm approach (permission vs inexact acceptance) per current Expo docs and Play
   policy — ADR.
2. Default reminders (none by default vs suggested defaults the user confirms, e.g. flights 3h).
3. Notification content on lock screen (show booking refs or not).

## In scope

- Table `reminders` in sync registry.
- Shared pure functions: fire-time computation, desired set, deterministic keys (+ full tests).
- Mobile: reminder editor on items/transport/stays (presets + custom), permission pre-prompt and
  denied state, Android channel, reconcile engine + `scheduled_notifications` table, triggers
  (local change, pull, foreground, TZ change, logout), notification tap → open item (warm + cold
  start), dev debug list of scheduled notifications.
- Tests per `notifications-reminders` → Tests; E2E journey 5.

## Out of scope

Server push notifications, email reminders.

## Exit criteria

- [ ] Reminder for a flight in a different zone fires at the right instant (unit + manual test with
      device TZ changed).
- [ ] Moving/editing an event reschedules; deleting cancels; reconcile twice = no duplicates (tests).
- [ ] Past events never schedule; >64 future reminders handled by nearest-N.
- [ ] Permission denied path works; reminders still saved.
- [ ] Tap opens the right item from killed state.
- [ ] `pnpm check` passes; reviewer APPROVE.
