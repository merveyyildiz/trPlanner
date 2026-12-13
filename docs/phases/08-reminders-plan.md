# Phase 8 — Notifications & reminders: plan

> **Status: APPROVED by the user on 2026-12-13.** Planning doc (architect). Scope source of truth:
> [08-reminders.md](08-reminders.md) plus the approved additions below (bell icon on timeline rows;
> max 5 reminders per target).
> ADRs (all **Accepted** 2026-12-13): [0020](../decisions/0020-reminders-platform.md) platform,
> [0021](../decisions/0021-reminders-schema.md) schema,
> [0022](../decisions/0022-reminder-defaults-and-content.md) defaults + lock-screen content.

## What you'll have at the end

- On a flight, train, stay (check-in / check-out), meal or activity you can add up to 5 reminders
  (presets 1 gün / 3 saat / 1 saat / 30 dk / saatinde with one marked "Önerilen", or a custom
  offset before the event); after saving a new transport or stay a toast offers the suggested
  reminder in one tap. They sync like any other data and keep working offline. Timeline rows with
  an active reminder show a small bell.
- On Android (and iOS, untested) the phone shows the notification at the right instant in the
  event's own zone, also after you change the phone's timezone; editing or moving the event
  reschedules, deleting it cancels, nothing is ever duplicated.
- Tapping a notification opens that item's sheet on its day, also when the app was killed.
- Permission denied is handled (reminders saved, "Bildirimler kapalı — Ayarları aç"); a dev debug
  list shows what the OS has scheduled.

## Decisions (accepted 2026-12-13)

1. **Android exact alarms (ADR 0020 Part 2):** (a) declare `SCHEDULE_EXACT_ALARM`, optional in-app
   ask, automatic inexact fallback. No `USE_EXACT_ALARM`, no `alarmClock`.
2. **Default reminders (ADR 0022 Part 1):** suggested preset the user confirms — "Önerilen" label
   in the editor + one-tap toast action after saving a new transport or stay. Nothing is
   auto-created.
3. **Lock-screen content (ADR 0022 Part 2):** what/when/where only; never booking ref, seat, cost or
   note text.
4. **Schema (ADR 0021):** exclusive arc `item_id`/`stay_id` + `anchor`; **offset-only**
   (`offset_minutes`), no absolute date/time mode. **Max 5 live reminders per target**, enforced in
   the device UI/operations only; the server accepts more (ADR 0021 Part 6).
5. **Reconcile authority (ADR 0020 Part 4):** OS pending list authoritative, `identifier` =
   deterministic key; nearest 50.
6. **Device test path (ADR 0020 Part 6):** one EAS `preview` Android APK the user installs; the API
   is reached through an HTTPS tunnel.
7. **Scope addition:** small bell icon on timeline rows that have a live, active reminder, with an
   accessibility label.

## Steps

1. **product-ux** — `docs/design/screens/reminders.md`: reminder section in Item/Transport/Stay
   detail sheets (list, add, presets, custom offset, "Önerilen", inactive states "Pasif: saat yok" /
   "plana eklenmemiş" / "Geçti"), stay anchor picker (Giriş/Çıkış), permission pre-prompt + denied
   banner, exact-alarm hint (Android 12+), web "desteklenmiyor" line, notification title/body
   templates (ADR 0022), conflict field labels, delete-dialog wording ("N hatırlatıcı da silinir"),
   notification icon guidance, the 5-per-target limit state (add disabled + reason), the
   post-save toast action for transport/stay, and the timeline bell icon (size, placement,
   a11y label). Can run in parallel with step 2.
2. **backend-engineer — shared** (`packages/shared`):
   - `src/contracts/reminders.ts`: `REMINDER_ANCHORS`, `REMINDER_OFFSET_MAX`,
     `REMINDERS_PER_TARGET_MAX = 5` (device-side constant; **not** enforced by any server schema),
     `reminderTargetIssue`, `ReminderCreatePatch`, `ReminderUpdatePatch`, `ReminderWire`; export
     from `contracts/index.ts`. Offset-only: no absolute-time fields.
   - `src/contracts/sync.ts`: registry entry `reminders` (parents trips, itinerary_items, stays),
     after `notes`.
   - `src/reminders/` (exported from the package root): `resolveReminderEvent` (item/stay +
     anchor → `{local, tz} | null`, idea/untimed → null with reason), `reminderFireAt`,
     `fnv1a32`, `reminderKey`, `computeDesiredNotifications({sources, now, limit = 50})`
     (dedupe → drop past → sort → nearest N). Pure; `now` injected. Also export the `time/`
     helpers the mobile side needs (closes the STATUS note about `addDays`/`time/` not exported).
3. **backend-engineer — API** (`apps/api`):
   - `src/db/schema.ts` reminders table; `drizzle-kit generate` → `drizzle/0006_reminders.sql`
     (read it; additive only).
   - `src/modules/reminders/{repository,apply}.ts` (`makeApplier`, ADR 0021 Part 4 rules; no
     per-target count check) + `routes.test.ts` (integration, real Postgres).
   - Cascades: `itinerary/apply.ts` remove → `tombstoneRemindersOfItem`; `stays/apply.ts` remove →
     `tombstoneRemindersOfStay`; `trips/apply.ts` remove → `tombstoneRemindersOfTrip`;
     `sync/apply.ts` `ENTITY_APPLIERS.reminders`.
4. **mobile-engineer — data layer, SQLite V7** (`apps/mobile/src/features/data/schema.ts`
   `SCHEMA_V7`, `SCHEMA_VERSION = 7`):
   - `features/reminders/{types,repository,operations,cascade,use-reminders}.ts`: `createReminder`
     (refuses a 6th visible reminder on the same target; also used by the toast action),
     `updateReminder` (offset/enabled), `deleteReminder`, `useReminders(target)`,
     `useActiveReminderTargets(dayId)` (one query: target ids with a live, enabled, resolvable,
     future reminder — feeds the timeline bell),
     `getReminderSources(db)` (one join query over visible reminders + items + stays + trips →
     input for `computeDesiredNotifications`), `dropQueuedReminderWrites` (never-synced parent).
   - Wire `reminders` into `trip-repository.ts` (`ENTITY_TABLE`, `upsertWireRow`, `getMaxServerSeq`,
     `softDeleteTrip`), `conflict-resolver.ts`, `conflict-labels.ts`, `ensureDatabaseOwner` (also
     clears `scheduled_notifications`), item/stay delete operations (cascade helper).
5. **mobile-engineer — reconcile engine** (no UI yet):
   - `npx expo install expo-notifications`; `app.json`: plugin `expo-notifications` (icon/color),
     `android.permissions: ["android.permission.SCHEDULE_EXACT_ALARM"]`.
   - `features/reminders/notifications/adapter.ts` (interface), `adapter.native.ts`
     (expo-notifications: channel `reminders`, permissions, exact-alarm state, schedule with
     `identifier = key` + DATE trigger, list, cancel, cancelAll, response listeners),
     `adapter.web.ts` (no-op, `isSupported: false`), `fake-adapter.ts` (tests).
   - `content.ts` (pure title/body per ADR 0022), `reconcile.ts` (ADR 0020 Part 4: OS-authoritative
     diff, rewrite `scheduled_notifications`, full reschedule on exact-grant change),
     `RemindersProvider.tsx` in `app/(app)/_layout.tsx` under `SyncProvider`: mutex + debounce;
     triggers data-changed, mount, foreground, device-TZ change, permission change.
   - Logout: `AuthProvider.logout` + session-expired handler call `cancelAll` first (adapter imported
     directly; no DB needed).
   - Tap: `tap-route.ts` (pure-ish resolver: data payload + SQLite → href or fallback) and
     `useNotificationTap()` (warm listener + cold-start last response, dedup by request id), mounted
     in `app/(app)/_layout.tsx`; uses existing `?open=item:<id>|stay:<id>`.
6. **mobile-engineer — UI** (per step 1 spec): `ReminderSection` in `ItemDetailSheet.tsx`,
   `TransportDetailSheet.tsx`, `StayDetailSheet.tsx`; `ReminderEditorModal` (on `FormModalShell`,
   like `NoteEditorModal`; "Önerilen" preset, add disabled at 5); permission pre-prompt + denied
   banner; exact-alarm hint; transport/stay-create toast action (suggested preset, one tap); bell
   icon on timeline rows (item rows, transport rows, derived stay check-in/out rows) with an a11y
   label, driven by `useActiveReminderTargets`; dev screen `app/(app)/dev/notifications.tsx` + `features/dev/NotificationsDebugScreen.tsx`
   (desired set, OS list, table rows, "Şimdi uzlaştır", "1 dk sonra test bildirimi"); profile entry
   gated by `__DEV__ || EXPO_PUBLIC_DEV_TOOLS === '1'`; `eas.json` with a `preview` APK profile.
7. **qa-engineer** — fill test gaps (list below), `pnpm check`, run journey 5 on web (Playwright MCP,
   ADR 0019), prepare the device script; the user runs the device script on the EAS APK (or the
   criteria are reported as not verified).
8. **reviewer** — full phase diff; focus: duplicates, cancellation on delete/logout, device-TZ
   independence, cross-user, CHECKs mirrored in Zod, no booking ref in content, web bundle free of
   `expo-notifications`.

## Data model / contract changes

- PostgreSQL migration `0006_reminders` (additive): table `reminders` (ADR 0021 Part 3).
- SQLite V7 (additive): `reminders`, `scheduled_notifications` (device-only).
- Sync registry: new entity `reminders`; no protocol change; no new REST endpoint (writes via
  `/v1/sync/push`, reads via pull).
- Notification `data`: `{ v: 1, kind: 'reminder', reminderId, tripId, target, targetId }`.

## Tests

- **Shared (unit):** fire time with device TZ `America/Los_Angeles` and event `Europe/Istanbul`;
  flight IST 22:30 → reminder 3 h; DST gap (`Europe/Berlin` last Sunday of March 02:30, resolved
  forward) and overlap (last Sunday of October 02:30, earlier); offset across a DST night (24 real
  hours); `Asia/Kathmandu`, `Pacific/Auckland`; past dropped (fireAt == now dropped); event in
  future but fireAt past → dropped; nearest-N with 70 reminders → first 50 by instant, ties by key;
  duplicates collapsed; untimed/idea/stay-without-time → inactive; key stable across runs, changes
  with event time, offset, content; contract CHECK mirrors. Run the suite once with `TZ` set to a
  non-UTC zone.
- **API (integration, real Postgres):** create/update/delete; validation errors (two targets,
  wrong anchor, offset out of range); target of another user or another trip → `rejected NOT_FOUND`;
  target tombstoned → stored tombstoned; cascades on item/stay/trip delete; day removal leaves
  reminders live; idempotent replay; version conflict; pull includes tombstones; a 6th reminder on
  one target is **applied** (server accepts more than 5; two-device case).
- **Mobile logic (jest):** V6 → V7 migration with pending outbox rows; reminder operations write row
  - outbox in one transaction; `createReminder` refuses a 6th on one target (stay: across both
    anchors) and allows it again after one is deleted; `useActiveReminderTargets` excludes disabled,
    untimed, idea and past reminders; item/stay delete queues no reminder delete and hides reminders;
    never-synced parent drops queued reminder writes; trip delete + keep-trip restores; owner switch
    clears tables. Reconcile with fake adapter: initial schedule, second run = zero calls, event moved
    → cancel + schedule, reminder disabled/deleted → cancel, item renamed → replaced, permission
    denied → nothing scheduled + table empty, exact-grant change → full reschedule, OS lost a
    notification → rescheduled, logout → cancelAll, web adapter → no calls. Tap resolver: item on
    day, stay check-in/out day, deleted target, idea item.
- **Mobile components (RNTL):** ReminderSection states (loading/empty/error/list, inactive labels,
  denied banner, web line), editor presets/"Önerilen"/custom/validation/duplicate prevention/add
  disabled at 5 (and a target synced with >5 lists all of them), post-save toast action creates
  exactly one reminder, timeline bell shown only for active reminders with its a11y label.
- **E2E journey 5 (web, Playwright MCP):** login → trip → add flight → open sheet → add "3 saat
  önce" → reminder listed with computed time (event zone + device zone) → bell visible on the
  flight's timeline row → edit flight time → listed
  time moves → dev notifications screen shows the desired entry (marked "web: zamanlanmadı") →
  server row confirmed via pull/DB → delete flight → reminder gone. Native scheduling half: device
  script (ADR 0020 Part 6).

## Out of scope (explicitly)

Server push, email reminders, background reconcile (`expo-background-task`), absolute-time
reminders (offset-only accepted, ADR 0021), arrival reminders, reminders on places/days/trips,
server-side enforcement of the 5-per-target limit, auto-created default reminders, lock-screen
detail setting, Web Notifications API, `USE_EXACT_ALARM`, `alarmClock` delivery, iOS device
verification.

## Risks

| Risk                                                                                                | Mitigation                                                                                                                             |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| No Android build: the two device criteria (TZ-changed firing, killed-state tap) cannot be proven    | EAS `preview` APK (decision 6); otherwise report PARTIAL with those two deferred                                                       |
| Release APK cannot reach a plain-HTTP local API (Android blocks cleartext in release)               | Expose the API over an HTTPS tunnel for the test and set `EXPO_PUBLIC_API_URL` in the profile                                          |
| Exact-alarm grant missing on Android 14+ (default denied) → late notifications                      | Optional hint + automatic inexact fallback; reschedule on grant change; device script runs with grant on and off                       |
| Stale notification when the event was changed on another device and this phone has not opened since | Accepted for v1 (no background sync); foreground reconcile fixes it at next open                                                       |
| More than 50 future reminders and app never opened → later ones not scheduled                       | Documented; debug list shows "waiting"; foreground reconcile refills                                                                   |
| `expo-notifications` pulled into the web bundle or Jest                                             | `.native.ts` / `.web.ts` split; tests inject the fake adapter                                                                          |
| Adding `reminders` to the registry breaks mobile typecheck until step 4                             | Expected (same as 7b); steps 2-4 land back to back                                                                                     |
| A DB CHECK reachable through push → 500 for the whole batch (7b leftover a)                         | Every CHECK mirrored in Zod and tested; optional: fix savepoint-per-mutation now (ask user, it is in Deferred)                         |
| Cold-start tap fires before auth/DB are ready                                                       | Handler lives inside `app/(app)` after `OwnerGate`; last response read there, dedup by request id                                      |
| Logout leaves OS notifications of the previous user                                                 | `cancelAll` in logout and session-expired paths + owner-switch table clear; tested                                                     |
| Two offline devices push past the 5-per-target limit                                                | Accepted by design (ADR 0021 Part 6): server applies all, UI lists all and blocks further adds; duplicates collapse in the desired set |

## New dependencies

- `expo-notifications` `~58.1.x` (SDK 58 recommended `~58.1.11`, via `npx expo install`) — local
  scheduling, channels, permissions, tap responses. Alternative considered: `@notifee/react-native`
  (third-party, outside the Expo SDK set; rejected in ADR 0020).
- Dev tooling (already approved 2026-11-21): `eas-cli` for the preview APK. No other dependency.

## Learning focus

1. **Projection vs data**: reminders are synced records; OS notifications are a rebuildable
   device-local projection, made idempotent by deterministic identifiers.
2. **Instants vs wall-clock** for scheduling: the OS gets an absolute instant, so device timezone
   changes cannot move it.
3. **Android alarm policy**: exact vs inexact alarms, special app access, and Play restricted
   permissions.

Approved 2026-12-13 (see `docs/STATUS.md` approvals log).
