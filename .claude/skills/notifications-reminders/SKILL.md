---
name: notifications-reminders
description: Local notifications and reminders in trPlanner — reminder records, computing fire times across timezones and DST, idempotent reconciliation with expo-notifications (no duplicates), rescheduling and cancellation, the iOS pending-notification limit, Android channels and exact alarms, permissions and testing. Use for any reminder, notification or scheduling work.
---

# Notifications & reminders

## Principles

- Reminders are **data** (synced `reminders` table, see `travel-domain`). Scheduled OS
  notifications are a **device-local projection** of that data. They are rebuilt, never edited
  in place.
- **Local notifications only** (`expo-notifications` scheduling). They fire offline. No server push
  in v1.
- One function decides what should be scheduled; one function makes the OS match it.

## Computing fire times (pure, in `packages/shared/src/reminders/`)

```
desired = reminders(enabled, not deleted)
  → resolve target event's local time + tz (item start, transport depart, stay check-in/out)
  → eventInstant = toInstant(local, tz)            // via shared time module
  → fireAt = eventInstant − offset  (or toInstant(absolute_local, absolute_tz))
  → drop if fireAt <= now                            // past events never fire
  → sort by fireAt, take the first N (N = 50, leaving headroom under iOS's 64 pending limit)
```

- Each desired notification has a deterministic key:
  `hash(reminder_id, target version-relevant fields, fireAt)`.
- Untimed items cannot have offset reminders (UI prevents it; computation skips them defensively).

## Reconciliation (in `apps/mobile/src/notifications/reconcile.ts`)

- Local table `scheduled_notifications (key, os_identifier, reminder_id, fire_at)`.
- `reconcile()`: compute desired set → cancel OS notifications whose key is not desired → schedule
  desired keys not yet scheduled → update the table. Idempotent: running it twice changes nothing.
  This is what prevents duplicates.
- Run `reconcile()` (debounced, serialized) after: any local change to reminders or their target
  events, sync pull applied, app start/foreground, timezone change (listen for device TZ change on
  foreground by comparing `Intl.DateTimeFormat().resolvedOptions().timeZone`), login/logout
  (logout → cancel all).
- Use `SchedulableTriggerInputTypes.DATE` triggers with the **absolute instant** — the OS then fires
  at the right moment regardless of the device's zone changes in between.

## Content

- Title: what + when in the event's zone ("Flight TK1035 departs at 10:15 (Istanbul time)").
- Body: key practical info (terminal/gate, booking ref, address). No sensitive data beyond what the
  user entered; consider lock-screen visibility.
- `data: { tripId, dayId, itemId }` → tapping opens the item (handle cold start via
  `getLastNotificationResponseAsync`).

## Platform specifics (verify against the SDK version in use)

- **iOS:** max 64 pending local notifications per app → the N-limit + reconcile on foreground.
  Permission prompt once; ask in context with a pre-prompt.
- **Android:** create notification channels (e.g. `reminders`, high importance) before scheduling.
  Android 13+ needs `POST_NOTIFICATIONS` runtime permission. Exact timing on Android 12+ may need
  `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM` — check current Expo docs and Play policy in the
  Phase 8 ADR; otherwise notifications may be delayed by Doze.
- Expo Go has limitations for notifications — use the dev build.

## UX

- Offsets: 1 day, 3 hours, 30 minutes, custom (absolute date/time in the event's zone or custom
  offset). Multiple reminders per event allowed (dedupe identical ones).
- Permission denied → reminders still saved; show "Notifications are off — Open Settings".
- Show scheduled reminders on the item detail with their computed local fire time.

## Tests (pure functions first)

- Fire time across zones (device ≠ event zone), DST gap/overlap, past events dropped, N-limit
  ordering, deterministic keys stable across runs and changed when event time changes.
- Reconcile with a fake notifications adapter: initial schedule, no-op rerun, event moved →
  cancel + reschedule, reminder deleted → cancel, logout → cancel all.
