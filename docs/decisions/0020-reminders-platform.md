# ADR 0020 — Reminders platform: expo-notifications, Android exact alarms, reconcile, web, testing

- **Status:** Accepted
- **Date:** 2026-12-13 (proposed and accepted)
- **Phase:** 8 — Notifications & reminders

## Context

Phase 8 needs local reminders that fire offline, at the right instant across zones and DST, never
duplicated, rescheduled on edits and cancelled on deletes (spec `docs/phases/08-reminders.md`).
Constraints: no server push (out of scope), no runtime AI, offline-first (AGENTS §2.3), Expo SDK 58 /
RN 0.87 / new architecture. `expo-notifications` is **not installed** today. The only environment
that runs the app today is **Expo web** (E2E by Playwright MCP, ADR 0019); there is no Android dev
build and no emulator (no Android SDK on the dev machine), and the phone could not reach the dev
server over the "Public" Wi-Fi (STATUS, Phase 6/7 notes).

### Verified facts (2026-12-13)

| Fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Source                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK 58 recommended version of `expo-notifications` is `~58.1.11`; platforms listed: `android`, `ios` only.                                                                                                                                                                                                                                                                                                                                                                                                                  | https://docs.expo.dev/versions/latest/sdk/notifications/                                                                                                                                        |
| "Local notifications (in-app notifications) remain available in Expo Go." Push is unavailable in Expo Go on Android from SDK 53.                                                                                                                                                                                                                                                                                                                                                                                            | same page                                                                                                                                                                                       |
| DATE trigger = `SchedulableTriggerInputTypes.DATE`, fires once at `date`; Android-only `delivery: 'bestEffort' \| 'alarmClock'`, default `'bestEffort'`. `bestEffort` "uses `setExactAndAllowWhileIdle()`"; "Without the exact alarm permission, the system may deliver the notification later than requested." `alarmClock` uses `setAlarmClock()`, shows an alarm icon in the status bar, needs `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`, otherwise falls back to `bestEffort`.                                        | same page (NotificationDelivery)                                                                                                                                                                |
| Source (sdk-58): if API < 31 or `canScheduleExactAlarms()` → `setExactAndAllowWhileIdle(RTC_WAKEUP)`; else `setAndAllowWhileIdle(RTC_WAKEUP)` (inexact). No crash without the permission.                                                                                                                                                                                                                                                                                                                                   | https://raw.githubusercontent.com/expo/expo/sdk-58/packages/expo-notifications/android/src/main/java/expo/modules/notifications/service/delegates/ExpoSchedulingDelegate.kt                     |
| The config plugin does **not** add an exact-alarm permission; it must be declared via `android.permissions`. `requestExactAlarmPermissionsAsync()` opens the system "Alarms & reminders" page and rejects if `SCHEDULE_EXACT_ALARM` is not declared; `getExactAlarmPermissionsAsync()` checks it. `RECEIVE_BOOT_COMPLETED` is added automatically (alarms restored after reboot).                                                                                                                                           | Expo notifications page                                                                                                                                                                         |
| Android: the permission prompt "will not appear until at least one notification channel is created"; after creation only a channel's name/description can change. A `setNotificationHandler` is needed to present notifications while the app is foregrounded.                                                                                                                                                                                                                                                              | Expo notifications page                                                                                                                                                                         |
| Inexact `setAndAllowWhileIdle()`: on Android 12+ "the system invokes the alarm within one hour of the supplied trigger time, unless any battery-saving restrictions are in effect". `SCHEDULE_EXACT_ALARM` is user-granted, "not pre-granted to fresh installs of apps targeting Android 13 (API level 33) and higher"; when revoked "your app stops, and all future exact alarms are canceled". `USE_EXACT_ALARM` is granted automatically, cannot be revoked, limited use cases.                                          | https://developer.android.com/develop/background-work/services/alarms/schedule                                                                                                                  |
| Play policy, `USE_EXACT_ALARM`: "apps must only declare this permission if their core functionality supports the need for an exact alarm"; examples "an alarm or timer app", "a calendar app that shows event notifications"; others "should evaluate if using SCHEDULE_EXACT_ALARM as an alternative"; non-qualifying apps "will be disallowed from publishing". Play Console declaration required. (The URL the brief named, answer/12253906, is now the "Developer Program Deadlines" page and has no exact-alarm text.) | https://support.google.com/googleplay/android-developer/answer/13986130                                                                                                                         |
| iOS: "there is a limit of 64 for how many simultaneous notification requests can be active/pending at one time per app. This is a system limit" (Apple engineer, Jan 2026). Which requests iOS keeps beyond 64 is reported inconsistently, so we never schedule more than our own N.                                                                                                                                                                                                                                        | https://developer.apple.com/forums/thread/811171                                                                                                                                                |
| Web: `scheduleNotificationAsync` throws `UnavailabilityError` when the native scheduler is missing (web).                                                                                                                                                                                                                                                                                                                                                                                                                   | https://unpkg.com/expo-notifications@55.0.16/src/scheduleNotificationAsync.ts (pattern unchanged in 57: https://app.unpkg.com/expo-notifications@57.0.3/files/src/scheduleNotificationAsync.ts) |

## Part 1 — Notification library

### Option A — `expo-notifications` (recommended)

- First-party Expo module, SDK-versioned, config plugin, DATE triggers with an absolute `Date`,
  channels, permissions, tap responses (warm listener + last response for cold start).
- Cons: no web implementation; Android exact timing depends on a special permission (Part 2).

### Option B — `@notifee/react-native`

- Richer Android features (timestamp triggers with `alarmManager`), but a third-party native module
  outside the Expo SDK version set, config plugin and new-arch support to re-verify on every SDK
  bump. Rejected: more risk for features we do not need (no grouping, no progress, no actions).

**Recommendation: A.** Install with `npx expo install expo-notifications` (resolves the SDK 58
version, `~58.1.x`). No other new dependency (permission settings use RN `Linking.openSettings()`;
device zone via `Intl`).

## Part 2 — Android exact alarms (spec decision #1)

|                                             | (a) Declare `SCHEDULE_EXACT_ALARM`, ask optionally                                                     | (b) Declare `USE_EXACT_ALARM`                                                                                                                                                  | (c) Accept inexact                                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Timing                                      | Exact when the user grants "Alarms & reminders"; otherwise automatic inexact fallback (library source) | Always exact                                                                                                                                                                   | Within ~1 h on Android 12+, later under Doze/battery saver                                            |
| Default on Android 14+ fresh install        | Denied until the user opens the settings page                                                          | Granted                                                                                                                                                                        | n/a                                                                                                   |
| Play policy                                 | Allowed; no restricted-permission category                                                             | Restricted: core function must be alarm/timer/calendar-with-event-notifications; declaration form; real rejection risk for a travel planner whose core is planning, not alarms | None                                                                                                  |
| Cost                                        | 1 manifest entry, 1 optional settings prompt (product-ux), full reschedule when the grant changes      | 1 manifest entry, declaration form, possible store rejection                                                                                                                   | none                                                                                                  |
| Exit criterion "fires at the right instant" | Verifiable on a device with the grant on                                                               | Verifiable                                                                                                                                                                     | **Not strictly verifiable** (an hour of slack; a "30 min before" reminder may arrive after the event) |

- Is trPlanner a "calendar app that shows event notifications"? Arguably partly (it shows dated
  events and notifies about them), but Play reviewers judge the app's main purpose; a travel
  planner is not listed and a rejection would block release (Phase 10). Not worth the risk when (a)
  gives the same timing to users who want it.
- `alarmClock` delivery: rejected. Puts an alarm icon in the status bar for every pending reminder
  and Android reserves it for alarm-clock-like use; `bestEffort` with the grant is already exact
  (`setExactAndAllowWhileIdle`).

**Recommendation: (a).** Declare `android.permission.SCHEDULE_EXACT_ALARM` in `app.json`
`android.permissions`. Reminders work without the grant (inexact). On Android 12+ when the grant is
missing **and notification permission is already granted**, a dismissible hint (copy and exact
conditions in `docs/design/screens/reminders.md` S2) shows in the reminder section **and** at the
top of the reminder editor (S3), sharing one dismissal flag. Its action calls
`requestExactAlarmPermissionsAsync()` (opens system settings; never blocks). Because the
library chooses exact vs inexact **at schedule time**, the reconcile engine stores the last seen
grant state and, when it changes, cancels and reschedules all of our notifications. Revisit (b)
only if a Play pre-review confirms the calendar category applies.

Why this matters: Android silently turns "remind me 30 minutes before boarding" into "sometime in
the next hour" without this grant. The OS, not our code, decides; we can only ask and fall back.

## Part 3 — Channel, permission timing, foreground presentation

- One channel `reminders`, name "Hatırlatmalar" (description per screen spec S4), importance HIGH, created at app start on Android
  (before any permission request; channel id is effectively permanent, so pick it once).
- Permission (iOS, Android 13+ `POST_NOTIFICATIONS`): requested **in context** the first time the
  user adds a reminder, after an in-app pre-prompt (copy from product-ux). Denied → reminder is still
  saved and synced; the reminder section shows the denied banner (screen spec S2) with action "Ayarları aç"
  (`Linking.openSettings()`). Never prompt at app launch.
- `setNotificationHandler` shows banner + list + sound while the app is open.

## Part 4 — Reconcile engine (where the "no duplicates" guarantee comes from)

### Option A — Device table is authoritative (skill text)

- Diff desired vs `scheduled_notifications`. Cons: if the OS drops notifications (exact-alarm
  revocation cancels them, iOS cap, app reinstall with restored DB) the table lies and reminders are
  never rescheduled.

### Option B — OS list is authoritative, deterministic identifiers (recommended)

- Every notification is scheduled with `identifier = key` (deterministic, ADR 0021). Reconcile:
  `desired = computeDesired(...)`; `actual = adapter.listScheduled()` filtered to our prefix `rem:`;
  cancel `actual − desired`; schedule `desired − actual`; then rewrite `scheduled_notifications` to
  the result in one SQLite transaction (UI/debug projection, not the decision source).
- Re-scheduling an existing identifier replaces it on both platforms, so even a crash between
  schedule and table write cannot produce a duplicate. Running twice = zero OS calls the second time.
- Serialized (mutex + rerun flag, same pattern as `SyncProvider`), debounced ~750 ms.

**Recommendation: B.** The table still exists (spec), but as a cache for the debug list and for the
"scheduled for …" line in detail sheets.

### Limit

N = **50** nearest future notifications (headroom under iOS 64). Same N on Android for identical
behaviour and tests. Later reminders are scheduled as earlier ones fire, on the next reconcile
(foreground). Known limit: with >50 future reminders and the app never opened, the 51st+ never get
scheduled (surfaced in the debug list as "waiting").

### Triggers

| Trigger                                                       | Hook                                                                                                                                                                                                                                               |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local change to reminders or their targets; sync pull applied | `subscribeToDataChanges` (fires for local writes and sync results) → debounced reconcile                                                                                                                                                           |
| App start, foreground                                         | mount of `RemindersProvider` in `app/(app)/_layout.tsx`; `AppState` `active`                                                                                                                                                                       |
| Device timezone change                                        | on foreground compare `Intl.DateTimeFormat().resolvedOptions().timeZone` with the stored one → reconcile (fire instants do not change, but the reconcile log/debug view and "today" logic do; it is the cheap way to prove device-TZ independence) |
| Notification / exact-alarm permission changed                 | checked on foreground; change → full reschedule (Part 2)                                                                                                                                                                                           |
| Logout / session expired                                      | `AuthProvider.logout` and the session-expired handler call `adapter.cancelAll()` **before** state flips; owner switch (`ensureDatabaseOwner`) also clears `reminders` and `scheduled_notifications`                                                |

Why this matters: the OS keeps notifications after logout; without the explicit cancel, the next
person to sign in on the phone would get the previous user's flight reminders (AGENTS §2.7).

### Tap handling

- `data = { v: 1, kind: 'reminder', reminderId, tripId, target: 'item' | 'stay', targetId }` (no
  content in data). Route is resolved **at tap time** from SQLite: item live and on a day →
  `/trips/{tripId}/days/{dayId}?open=item:{id}`; stay → the day whose date equals the anchor date →
  `?open=stay:{id}`; target gone or not on a day → trip overview + toast "Bu hatırlatmanın kaydı
  silinmiş."; trip gone → trips list + toast "Bu seyahat bulunamadı." (full table and copy:
  screen spec S6, which owns the copy).
- Warm: `addNotificationResponseReceivedListener`. Cold: the last-notification-response hook/getter
  (the v58 page shows both `useLastNotificationResponse` and `getLastNotificationResponse(Async)`
  with circular deprecation notes; the engineer pins the non-deprecated name at install time).
  Handled inside `app/(app)` (after auth + `OwnerGate`), de-duplicated by notification request id so
  a remount does not reopen the item.

## Part 5 — Web

### Option A — Platform-split adapter, no-op on web (recommended)

- `NotificationAdapter` interface; `adapter.native.ts` wraps `expo-notifications`; `adapter.web.ts`
  returns `isSupported: false` and no-ops. Metro platform extensions keep `expo-notifications` out of
  the web bundle entirely.
- On web reminders are created, edited, synced and listed with their computed fire time; the UI
  shows the web banner (screen spec S2: "Bu tarayıcıda bildirim gönderilmez. …"). The debug screen shows the desired set (computed),
  marked "not scheduled (web)".

### Option B — Web Notifications API implementation

- Rejected: browser notifications need the page open (no service-worker push in scope); web is a
  test surface, not a product target. Overengineering.

**Recommendation: A.**

## Part 6 — How to verify without an Android dev build

| Exit criterion                                                         | Proven by                                                               | Needs a real device?                           |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| Flight in another zone fires at the right instant                      | Unit tests (device TZ ≠ event TZ, run with `TZ` set)                    | **Yes** for the manual half: device TZ changed |
| Move/edit reschedules, delete cancels, reconcile twice = no duplicates | Shared + reconcile tests with fake adapter                              | No (device check is a bonus via debug list)    |
| Past never scheduled; >64 → nearest-N                                  | Shared unit tests                                                       | No                                             |
| Permission denied path; reminders still saved                          | Component tests + web (no permission on web)                            | OS prompt itself: yes                          |
| Tap opens the right item from killed state                             | Unit test of the route resolver; component test of the response handler | **Yes**                                        |

Options for the device half:

1. **EAS cloud build, `preview` profile, Android APK (recommended).** No local Android SDK needed;
   the APK embeds the JS bundle, so the phone does not need to reach the dev server (sidesteps the
   Public Wi-Fi problem) and points at a reachable API (`EXPO_PUBLIC_API_URL` to a tunnel or a
   hosted API). Requires: Expo account (user), `eas.json` (engineer), `eas-cli` (already approved
   2026-11-21). The debug list is `__DEV__`-gated today; the preview profile sets
   `EXPO_PUBLIC_DEV_TOOLS=1` so the dev menu entries show in that build only.
2. Expo Go over `expo start --tunnel`: local notifications work in Expo Go, so it is good for a
   quick look, but our `app.json` (exact-alarm permission, icon) does not apply, cold start reloads
   Expo Go rather than our app, and Expo Go must match SDK 58. Not valid evidence for the tap or
   exact-timing criteria.
3. Android emulator: needs Android Studio/SDK (not installed). Fallback only.

Manual device script (in the phase report): set a flight departing in 15 min in `Europe/Istanbul`
with a 10-min reminder; set the device zone to `America/Los_Angeles`; debug list shows the same
UTC instant; swipe the app away; the notification arrives at the expected minute (exact grant on);
tap → app opens on that day with the flight sheet open. Repeat once with the grant off and record
the observed delay. **iOS is not verifiable** in this environment (no Mac/iPhone build path);
recorded as a deferred device check.

## Decision

Accepted by the user on 2026-12-13:

> "Android exact alarms = option (a) declare SCHEDULE_EXACT_ALARM, optional in-app ask, inexact
> fallback; OS pending list is authoritative for reconcile (identifier = deterministic key);
> nearest-50; device test path = one EAS `preview` APK (user installs it; API reached via an HTTPS
> tunnel)."

- Library: `expo-notifications` (Part 1, option A).
- Android exact alarms: Part 2 option (a). `USE_EXACT_ALARM` and `alarmClock` delivery are not used.
- Reconcile: Part 4 option B, the OS pending list (filtered to the `rem:` prefix) is authoritative;
  `identifier = key` (ADR 0021); `scheduled_notifications` is a projection only. N = 50.
- Web: Part 5 option A (no-op adapter).
- Device verification: Part 6 option 1, one EAS `preview` Android APK that the user installs; the
  API is reached through an HTTPS tunnel (`EXPO_PUBLIC_API_URL` in the profile).

## Consequences

- New dependency `expo-notifications` (~58.1.x); `app.json`: plugin entry, `android.permissions`
  `SCHEDULE_EXACT_ALARM`; a monochrome notification icon asset (product-ux) or the default icon.
- New mobile module `src/features/reminders/` (adapter, reconcile, provider, tap routing, UI).
- `AuthProvider.logout` and the session-expired path gain a cancel-all; `ensureDatabaseOwner`
  clears the new tables.
- Phase 8 cannot close the two device criteria until the user produces one EAS APK; if that is not
  possible, the phase closes PARTIAL with those two criteria deferred (user decision).
- Deferred: background reconcile (`expo-background-task`), iOS device verification, Web
  notifications, `alarmClock` delivery.
