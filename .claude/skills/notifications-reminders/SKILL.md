---
name: notifications-reminders
description: Local notifications and reminders in trPlanner — reminder records, computing fire times across timezones and DST, idempotent reconciliation with expo-notifications (no duplicates), rescheduling and cancellation, the iOS pending-notification limit, Android channels and exact alarms, permissions and testing. Use for any reminder, notification or scheduling work.
---

# Notifications & reminders

Binding decisions: ADR 0020 (platform, reconcile, Android, web, device testing), ADR 0021 (schema,
sync, fire time, keys, per-target limit), ADR 0022 (suggested defaults, lock-screen content). If
this file and an ADR disagree, the ADR wins.

## Principles

- Reminders are **data** (synced `reminders` table). Scheduled OS notifications are a
  **device-local projection**: rebuilt, never edited in place.
- **Local notifications only** (`expo-notifications`). They fire offline. No server push in v1.
- One pure function decides what should be scheduled; one reconcile makes the OS match it.

## Record shape (ADR 0021)

- Target = exclusive arc: exactly one of `item_id` / `stay_id`, plus `anchor`
  (`start` for items incl. transport departure; `check_in` | `check_out` for stays).
  No `target_type` / `target_id`.
- **Offset only:** `offset_minutes` 0..10080 before the event instant. No absolute date/time mode.
- Max **5 live reminders per target**, enforced in the device editor and `createReminder` only. The
  server accepts more (two offline devices may both add); never add a server CHECK/count for it.
- Inactive (no notification, still listed): target untimed, item unscheduled (idea), disabled.

## Fire times (pure, `packages/shared/src/reminders/`)

```
fireAt  = toInstant(event.local, event.tz).instant − offset_minutes   (ADR 0004 gap/overlap)
desired = visible, enabled, resolvable reminders
        → collapse duplicates (target, anchor, offset)
        → drop fireAt <= now          (now is a parameter; never read the device zone)
        → sort (fireAt, key) → first N = 50 (headroom under iOS's 64)
key     = "rem:" + reminderId + ":" + fireAtEpochMinutes + ":" + fnv1a32(title + body)
```

Offsets are real durations: "1 day before" across a DST night is 24 real hours.

## Reconcile (mobile, `features/reminders/`)

- **The OS pending list is authoritative.** Schedule with `identifier = key`.
  `actual = adapter.listScheduled()` filtered to prefix `rem:`; cancel `actual − desired`;
  schedule `desired − actual`; then rewrite `scheduled_notifications` (projection for UI/debug only,
  never the decision source). Second run = zero OS calls.
- DATE triggers with the absolute instant, so device-TZ changes cannot move a notification.
- Serialized + debounced. Triggers: local/sync data change, app start, foreground, device-TZ change,
  notification or exact-alarm permission change (→ full reschedule).
- Logout / session expired: `cancelAll()` before state flips; owner switch clears both tables.
- Web: no-op adapter (`adapter.web.ts`); `expo-notifications` must not enter the web bundle.

## Content (ADR 0022)

- What / when / where only. Title: title + local time in the event zone + city label, always (so
  content and key never depend on the device zone). Body: route, terminal, address; use " – " / " · ", not "→".
- **Never** booking ref, booking URL, seat, coach, cost or note text — not in title, body or `data`.
- `data = { v: 1, kind: 'reminder', reminderId, tripId, target, targetId }`; route resolved at tap
  time from SQLite (warm listener + cold-start last response, dedup by request id).

## Platform

- **iOS:** 64 pending limit → N = 50 + foreground reconcile. Not device-verified in v1.
- **Android:** channel `reminders` (HIGH) created at start, before any permission request.
  `POST_NOTIFICATIONS` asked in context (pre-prompt) the first time a reminder is added.
  Exact alarms: declare `SCHEDULE_EXACT_ALARM` only; optional in-app hint calls
  `requestExactAlarmPermissionsAsync()`; without the grant the library falls back to inexact
  (Android 12+: up to ~1 h late). Not `USE_EXACT_ALARM` (Play-restricted), not `alarmClock`.
- Device verification: one EAS `preview` APK, API via an HTTPS tunnel. Expo Go is not valid
  evidence for cold-start tap or exact timing.

## UX (details in `docs/design/screens/reminders.md`)

- Presets 1 gün / 3 saat / 1 saat / 30 dk / saatinde + custom offset; one preset marked
  "Önerilen". After saving a new transport/stay, a toast offers the suggested preset in one tap.
  Nothing is ever auto-created.
- Permission denied → reminders still saved; "Bildirimler kapalı — Ayarları aç".
- Timeline rows with an active reminder show a bell icon with an a11y label.

## Tests (pure functions first)

- Fire time with device TZ ≠ event TZ, DST gap/overlap, past dropped, nearest-50 ordering, duplicate
  collapse, keys stable and changed by time/offset/content.
- Reconcile with a fake adapter: initial schedule, no-op rerun, event moved, reminder
  disabled/deleted, OS lost a notification, permission change, logout → cancelAll, web → no calls.
- Device limit of 5 on the client; server applies a 6th.
