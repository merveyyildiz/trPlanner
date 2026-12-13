# Screen spec — Reminders & notifications (Phase 8)

> Status: **draft, updated with the user's decisions of 2026-12-13** (offset-only reminders,
> suggested presets, lock-screen variant A, max 5, timeline bell, optional Android exact alarms).
> Scope: [Phase 8](../../phases/08-reminders.md). Decisions: [ADR 0020](../../decisions/0020-reminders-platform.md),
> [ADR 0021](../../decisions/0021-reminders-schema.md), [ADR 0022](../../decisions/0022-reminder-defaults-and-content.md).
> Visual language, tokens, Turkish copy, 24 h tabular times, `Sheet` / `FormModalShell` /
> `NotesSection` / `Dialog` / `Toast` / `Banner` patterns: as in [day-timeline.md](day-timeline.md)
> and [bookings-notes.md](bookings-notes.md). Zones follow ADR 0013 (no timezone picker): a
> reminder's zone is always its event's zone.
> Example dates use the May 2026 sample trip of the earlier specs.

## Summary

A reminder is something the user sets on one timed event: an item (activity, meal, place, note
item), a transport leg (its departure) or a stay (check-in or check-out). Every reminder is an
**offset before the event time** (0 min to 7 days), so it moves with the event automatically.
There are no fixed-date reminders, and untimed items or ideas cannot get one. The app never creates
a reminder on its own. It marks one preset per event type as `Önerilen`, and after a new timed
transport or stay is saved, the save toast offers that preset as a one-tap action. Each detail
sheet gets a **Hatırlatmalar** section next to `Notlar`. The section always shows the computed
fire time in the event's zone, plus the device's clock when that differs, so the user can check
when the reminder will actually ring. Reminders are data. They save offline, sync, and are kept
whether or not notifications are allowed. The OS notification only mirrors that data on the device.
The UI says plainly when a reminder will not ring: it is past, the event has no time, notifications
are off, or the app is running on web. On Android without the exact-alarm grant, it says that a
notification may arrive late. Timeline rows with an active reminder show a small bell.

## Flows

**F1 Add with a preset (main path, one tap).**

1. Open the detail sheet of an item / transport / stay → `Hatırlatmalar` section.
2. Empty section on a timed event: the preset rows are already visible inline (S2 empty state).
   Section with reminders: tap `Hatırlatma ekle` and the preset panel expands inline (no second
   sheet). The suggested preset is first and carries the `Önerilen` tag.
3. Tap a preset (`3 saat önce · 14 May Per 07:15`). The reminder is written to SQLite + outbox in one
   transaction, `impactLight`, toast `Hatırlatma eklendi`, the new row appears in fire-time order.
   `reconcile()` runs (debounced).
4. If this is the first reminder on this device and permission is `undetermined` → F3 pre-prompt.
5. Offline: identical. The OS notification is local, so it schedules without a network.
6. At 5 reminders on this target, `Hatırlatma ekle` is disabled (S2 limit state).

**F2 Custom offset.** Preset panel → `Özel hatırlatma…` → editor (S3, full-screen modal on
`FormModalShell`) with `Özel süre` selected and the number field focused → number + unit →
live preview line → `Kaydet`. Range 0 min – 7 days (10080 min, ADR 0021). Out of range → inline
error, `Kaydet` disabled. Duplicate → inline error, `Kaydet` disabled. Fire time already past →
warning, save allowed (the row then reads `Geçmiş`). Then F1 steps 3–4.

**F3 Permission pre-prompt (once per device, in context).**

1. Trigger: the first successful save of a reminder while OS permission is `undetermined` (from a
   preset, the editor, or the toast action in F8). The reminder is **already saved** before the
   dialog shows.
2. `Dialog`: title `Hatırlatmalar bildirim olarak gelsin mi?`, body
   `Uçuşundan 3 saat önce gibi, seçtiğin zamanlarda telefonun haber versin. Bildirimler internet
olmadan da gelir.` (the example uses the reminder just saved). Actions: `Devam` (primary) /
   `Şimdi değil`.
3. `Devam` → OS prompt. Granted → no message (the row already shows its time). Then, on Android
   12+ without the exact-alarm grant, the exact-alarm hint banner (S2) appears in the section. It
   is not a second dialog. Denied → the S2 denied banner appears in place.
4. `Şimdi değil` → no OS prompt. The section shows the `undetermined` banner with `İzin ver`
   (calls the OS prompt directly; the pre-prompt is not repeated). A local device flag
   `notificationPrePromptSeen` stops the dialog from coming back.
5. Permission (notifications and, on Android, exact alarms) is re-read on app foreground, so
   returning from Settings updates every banner and the timeline bells.

**F4 Edit / delete.** Tap a reminder row → S3 prefilled (`Hatırlatmayı düzenle`), only the offset is
editable. The target and anchor are fixed: to change them, delete and add again. `Sil` (danger text
at the bottom) → dialog `Hatırlatma silinsin mi?` · `Sil` / `Vazgeç` → row gone, toast
`Hatırlatma silindi`, the OS notification is cancelled by reconcile. No undo.

**F5 Event changes under a reminder (no user action).**

- Time moved, day changed, zone changed → fire time recomputed, row updates live, notification
  rescheduled, timeline bell follows the row.
- Time cleared (item becomes untimed), stay time cleared, or item moved to Fikirler → reminders are
  **kept, not deleted**, and stop ringing. The rows show `Saat yok, bildirim gönderilmeyecek` (or
  `Fikirlerde, bildirim gönderilmeyecek`). The bell leaves the timeline row. Adding a time back, or
  putting the item back on a day, reactivates them. No new reminder can be added while the event is
  untimed (S2 untimed state).
- Event deleted → its reminders are tombstoned with it (server cascade, live-parent join on the
  device); notifications cancelled.
- Event time passes → reminder rows turn `Geçmiş`; nothing is deleted.

**F6 Tap a notification.** See S6.

**F7 Logout.** The existing logout confirm gets one more body line:
`Bu cihazdaki hatırlatma bildirimleri de kapanır.` All scheduled notifications are cancelled. They
come back after the next login and sync.

**F8 Suggested reminder after saving a new timed transport or stay (ADR 0022 B).**

1. The user saves a **new** transport whose departure has a time, or a **new** stay whose
   check-in or check-out has a time. This never happens on edit.
2. The existing save toast (`Eklendi`) carries one action, the suggested preset for that target:
   - flight → `Kalkıştan 3 saat önce hatırlat`
   - train / bus / ferry / car / other → `Kalkıştan 1 saat önce hatırlat`
   - stay with a check-in time → `Girişten 3 saat önce hatırlat`
   - stay with only a check-out time → `Çıkıştan 1 saat önce hatırlat`
3. Offered only when the suggested fire time is still in the future. Otherwise the toast has no
   action. Example: a flight departing in 2 hours gets no "3 saat önce" offer.
4. Tap the action → the reminder is created exactly as in F1 step 3. The toast is replaced by
   `Hatırlatma eklendi`. F3 runs if needed.
5. Ignore or dismiss it → nothing is created and the offer is not shown again for that record.
   The same preset stays available, tagged `Önerilen`, in the sheet's preset panel.
6. Offline and on web: the same (web shows the S2 web banner when the sheet is opened).

## Screens

### S1 Where the section lives

| Sheet                  | Position                                             | Anchor(s)                        |
| ---------------------- | ---------------------------------------------------- | -------------------------------- |
| `ItemDetailSheet`      | after booking / website buttons, **before** `Notlar` | item start                       |
| `TransportDetailSheet` | after the booking block, before `Notlar`             | departure (`Kalkış`) only        |
| `StayDetailSheet`      | after the booking block, before `Notlar`             | `Giriş` and `Çıkış` (user picks) |

The section is built once as `RemindersSection` (feature `src/features/reminders/components/`),
mirroring `NotesSection`'s header + list + add pattern. In the Fikirler view it shows the ideas
state (no adding; existing reminders listed as inactive).

### S2 Reminders section (`RemindersSection`)

Top → bottom:

1. **Header row**: `Hatırlatmalar` (`titleMedium`, role `header`) + count `(2)` + text button
   `Hatırlatma ekle` with `Plus` (44 pt, accent). Same as `NotesSection`. Hidden in the untimed and
   ideas states. Disabled at the limit.
2. **Banner** (at most one, see the priority below). Uses `Banner` with an action button (see the
   component flag).
3. **Reminder rows** (min 56 pt, full-width pressable, no card, hairline divider between rows):
   - Leading `Bell` icon 20 pt (`textMuted`). `BellOff` when this row will not ring (past / no time
     / in Fikirler / permission off / web).
   - Line 1 (`labelLarge`, `text`): the rule. `1 gün önce`, `3 saat önce`, `30 dk önce`,
     `2 sa 15 dk önce`, `Tam saatinde`. Transport: `Kalkıştan 3 saat önce`, `Kalkış saatinde`.
     Stays prefix the anchor: `Giriş · 1 gün önce`, `Çıkış · 30 dk önce`, `Giriş saatinde`.
     Offsets are shown normalised to the largest whole units (`135` min → `2 sa 15 dk`,
     `1440` → `1 gün`, `2880` → `2 gün`, `1500` → `1 gün 1 sa`).
   - Line 2 (`bodyMedium`, tabular): fire time in the **event's zone**, full date always:
     `14 May Per 07:15`, plus ` · İstanbul saati` when the event zone ≠ the device zone. Within 24 h,
     a trailing muted `· 2 sa 15 dk sonra` (minute tick, reuse `use-now`). Across a DST change,
     `1 gün önce` is 24 real hours (decided), so this line can show a different clock time than
     the event's. The line always shows the real computed time.
   - Line 3 (`bodySmall`, muted, only when the device zone ≠ the event zone):
     `Senin saatinle 06:15`, or `Senin saatinle 13 May 23:30` when the date differs too.
   - Status line instead of line 3 (`bodySmall`, muted) when it will not ring:
     `Geçmiş, bildirim gönderilmeyecek` · `Saat yok, bildirim gönderilmeyecek` ·
     `Fikirlerde, bildirim gönderilmeyecek`. Plus `Henüz eşitlenmedi` when the outbox entry is
     pending. Reminders beyond the nearest-50 scheduling window get **no** label (decided). They
     look like any upcoming row, and only the debug screen lists them as `limit dışı`.
   - Chevron right. Tap → S3 edit.
   - Order (presentation only): upcoming by fire instant ascending, then the rows that won't ring,
     with the past ones last.
4. **Preset panel** (inline, expands under the header when `Hatırlatma ekle` is tapped; always open
   in the empty state of a timed event). Stays first show a 2-option segmented control
   `Giriş` | `Çıkış` (defaults to the next one still ahead). Then four preset rows (56 pt) and
   `Özel hatırlatma…` (chevron):
   - Presets: `1 gün önce`, `3 saat önce`, `1 saat önce`, `30 dk önce`. Each row shows its fire time
     on the right (`14 May Per 07:15`, tabular). `Tam saatinde` and other values are in S3.
   - **Suggested preset** (ADR 0022): it moves to the top of the list and gets an `Önerilen` tag
     after the label. The tag is a small outlined pill (`labelSmall`, `text` colour, 1 pt `border`,
     radius `full`, 4/8 pt padding), so it does not depend on colour. The rest keep the order above.
     | Target                                                                                       | Suggested     |
     | -------------------------------------------------------------------------------------------- | ------------- |
     | Flight                                                                                       | `3 saat önce` |
     | Train / bus / ferry / car / other                                                            | `1 saat önce` |
     | Stay, `Giriş` anchor                                                                         | `3 saat önce` |
     | Stay, `Çıkış` anchor                                                                         | `1 saat önce` |
     | Every other timed item (meal, activity, place, note item)                                    | `30 dk önce`  |
     | Switching the stay segment re-orders the list and moves the tag to that anchor's suggestion. |
   - Preset row states: already exists → trailing `Check`, muted `Ekli`, disabled. The `Önerilen`
     tag stays, so the user can see the suggestion is already set. Fire time already passed →
     disabled, muted `Bu zaman geçti`. A preset is never pre-selected or saved without a tap.
   - Tapping outside the panel or `Hatırlatma ekle` again collapses it (non-empty state only).

**Banner priority** (one at a time, top wins): web → permission denied → permission
`undetermined` after `Şimdi değil` → Android exact alarms off. Banners show only when the section
has at least one reminder, or while the preset panel is open. Permission is never asked for on web,
or when the user has not added a reminder yet.

**States**

| State                                           | What shows                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loading (first SQLite read)                     | header + 1 `Skeleton` text line                                                                                                                                                                                                                                                                                          |
| Empty, timed event                              | muted `Hatırlatma yok. Bir tanesini seç:` + preset panel open                                                                                                                                                                                                                                                            |
| Untimed item (no reminders)                     | no header button, no presets. Muted text `Hatırlatma için önce bu öğeye saat ekle. Hatırlatmalar etkinlik saatinden önceye kurulur.` + secondary button `Saat ekle` (opens the item form focused on the time field).                                                                                                     |
| Untimed item with existing reminders            | the text and `Saat ekle` as above, then the existing rows with `Saat yok, bildirim gönderilmeyecek` (they can still be opened and deleted)                                                                                                                                                                               |
| Item in Fikirler                                | muted `Fikirlerdeki öğelere hatırlatma kurulamaz. Bir güne ve saate yerleştirince ekleyebilirsin.` + `Saat ekle` (opens the item form, where day and time are set); existing rows with `Fikirlerde, bildirim gönderilmeyecek`                                                                                            |
| Stay, selected anchor has no time               | the panel for that anchor shows muted `Giriş saati yok. Hatırlatma için saat ekle.` (or `Çıkış saati yok. …`) + `Saat ekle` (opens the stay form); no presets, no `Özel hatırlatma…`. The other anchor stays usable. Both untimed → the untimed state with the stay copy `Hatırlatma için giriş ya da çıkış saati ekle.` |
| Transport without a departure time              | the untimed state with `Hatırlatma için kalkış saati ekle.` + `Saat ekle` (opens the transport form)                                                                                                                                                                                                                     |
| Has reminders                                   | rows (S2.3)                                                                                                                                                                                                                                                                                                              |
| **Limit reached (5 on this target)**            | `Hatırlatma ekle` stays in place but disabled (`textMuted` label and icon, no press feedback, `accessibilityState.disabled`). Under the last row a muted line: `En fazla 5 hatırlatma eklenebilir. Yenisi için birini sil.` The preset panel cannot open. Rows stay editable.                                            |
| More than 5 (via sync from two offline devices) | all rows shown, same limit state; nothing is deleted automatically                                                                                                                                                                                                                                                       |
| Error (read failed)                             | `Hatırlatmalar yüklenemedi.` (danger, role alert) + `Tekrar dene`; the rest of the sheet stays usable                                                                                                                                                                                                                    |
| Save failed                                     | toast `Hatırlatma kaydedilemedi. Tekrar dene.`; the panel stays open                                                                                                                                                                                                                                                     |
| Permission `undetermined` after "Şimdi değil"   | `Banner` info: `Bildirim izni verilmedi. Hatırlatmalar kayıtlı ama bildirim gelmeyecek.` · action `İzin ver`                                                                                                                                                                                                             |
| Permission denied                               | `Banner` warning: message `Bildirimler kapalı. Hatırlatmalar kayıtlı ama bildirim gelmeyecek.`, action `Ayarları aç` → `Linking.openSettings()`                                                                                                                                                                          |
| **Android 12+, exact alarms off** (ADR 0020 a)  | `Banner` info, dismissible. See "Exact-alarm hint" below.                                                                                                                                                                                                                                                                |
| Web (Expo web)                                  | `Banner` info, no action: `Bu tarayıcıda bildirim gönderilmez. Hatırlatmalar telefonundaki uygulamada çalışır.` Adding and editing still work (it is synced data). No pre-prompt. Rows use `BellOff` without a status line (the banner says it once).                                                                    |
| Offline                                         | identical to online; no banner (nothing here needs a network)                                                                                                                                                                                                                                                            |
| Syncing                                         | per-row `Henüz eşitlenmedi`; global `SyncIndicator`                                                                                                                                                                                                                                                                      |
| Conflict                                        | ADR 0008 banner in the sheet as for other fields; conflict label `Hatırlatma zamanı` (only `offset_minutes` is user-editable in Phase 8)                                                                                                                                                                                 |
| Remote delete while open                        | editor closes, toast `Bu hatırlatma başka bir cihazda silindi.`; event deleted → the sheet's existing close + toast                                                                                                                                                                                                      |

**Exact-alarm hint (Android 12+ only, ADR 0020 option a).**

- Shown when all are true: Android API ≥ 31; notification permission granted (otherwise the
  permission banners have priority); `getExactAlarmPermissionsAsync()` says not granted; the
  section has at least one reminder that will ring, or the preset panel is open; the hint has not
  been dismissed on this device.
- Also shown at the top of S3 under the same conditions and with the same dismissal flag.
- Content: `Banner` info tone, `AlarmClock` icon (`textMuted`). Message
  `Bu telefonda bildirimler gecikebilir, bazen bir saate kadar. Tam zamanında gelmesi için
"Alarmlar ve hatırlatıcılar" iznini aç.` Action `İzin ver` → `requestExactAlarmPermissionsAsync()`
  (opens the system page; never blocks anything). Trailing `X` close button, 44 pt, label
  `"Uyarıyı kapat"`.
- Dismiss → device-local flag `exactAlarmHintDismissed` (not synced). The hint does not come back
  unless the grant was on and later revoked, which clears the flag so the hint shows once more.
- Returning from the system page (foreground re-read): granted → the banner disappears without a
  toast. Reconcile reschedules everything as exact (ADR 0020). Still denied → banner unchanged.
- Reminders save and schedule either way. The hint only explains the delay. It is not a gate.

### S3 Reminder editor (full-screen modal, `FormModalShell`)

Custom offset only. There is no mode switch and no date or time picker.

Header `Vazgeç` · `Yeni hatırlatma` / `Hatırlatmayı düzenle` · `Kaydet`.
Context line (muted, like the note editor): `Uçuş TK1035 · kalkış 14 May Per 10:15 İstanbul saati`
/ `Hotel Astoria · giriş 12 May Sal 15:00`.

0. Exact-alarm hint banner, when S2's conditions apply.
1. **Stays only, new reminder**: `Neye göre` segmented `Giriş` | `Çıkış`. Each segment shows its
   time below in muted text. A segment without a time is disabled and reads `saat yok`. In edit
   mode the anchor is shown as read-only text (`Giriş saatine göre`), because target and anchor
   are immutable.
2. **Ne kadar önce** chips: `1 gün` `3 saat` `1 saat` `30 dk` `Tam saatinde` (0 min) + `Özel süre`.
   The suggested chip has a muted `Önerilen` caption under it (same rule as S2). Opening from
   `Özel hatırlatma…` selects `Özel süre` and focuses the number field. Opening an existing reminder
   selects the matching chip, or `Özel süre` prefilled with the largest whole unit that fits
   (`135` → `135 dk`, `2880` → `2 gün`).
3. **`Özel süre`**: number field (numeric keypad, 1–5 digits) + unit segmented `dk` | `saat` | `gün`.
   Range 0 min – 7 gün (≤ 10080 min, `≤ 168 saat`, `≤ 7 gün`). Validation on blur and on unit
   change: `0 ile 7 gün arasında bir süre gir.` Decimals are not accepted (`1,5 saat` → use `90 dk`).
4. **Preview** (live region, `bodyMedium`): `Bildirim: 14 May Per 07:15 · İstanbul saati` +
   `Senin saatinle 06:15` when zones differ. Past → warning text (`warning` icon + `text` colour):
   `Bu zaman geçti. Hatırlatma kaydedilir ama bildirim gönderilmez.`
5. **Duplicate check**: same target + same anchor + same offset → inline error
   `Bu hatırlatma zaten var.` (role alert) and `Kaydet` disabled. Different offsets on the same anchor
   can never fall on the same instant, so no other duplicate rule is needed.
6. **Limit**: S3 cannot be opened for a new reminder at the limit (the entry point is disabled). Edit
   is always allowed.
7. `Sil` (danger text, edit mode only).

`Kaydet` is enabled when the value is valid and not a duplicate. In edit mode it is enabled only when
the offset changed. Unsaved-changes dialog as in Phase 5.

### S4 Notification content (decided: variant A, what / when / where only)

The text is fixed when the notification is scheduled and rebuilt whenever a field shown in it
changes. Language is Turkish. Times are always the event's wall-clock time **with its city**, so the
text stays right after the traveller's phone changes zone (no reschedule needed for that).
Day word: no word when the event is on the same local date as the fire time, `yarın` when it is the
next day, otherwise `14 May Per`. Titles start with the thing (glanceable when cut off at ~40
chars). No emoji, no exclamation marks. Android channel: id `reminders`, name `Hatırlatmalar`,
description `Uçuş, rezervasyon ve giriş saatleri için hatırlatmalar`, high importance.

| Event                  | Title                                                 | Body                                                    |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| Flight                 | `Uçuş TK1035 · yarın 10:15 kalkış (İstanbul saati)`   | `İstanbul Havalimanı – Budapeşte · Terminal 1, Kapı F4` |
| Train                  | `Tren FR 9615 · 14:05 kalkış (Roma saati)`            | `Roma Termini, Peron 12 – Firenze`                      |
| Restaurant reservation | `Café Central · 19:30 (Viyana saati)`                 | `Herrengasse 14`                                        |
| Check-in               | `Hotel Astoria · giriş 15:00 (Budapeşte saati)`       | `Kossuth Lajos u. 19`                                   |
| Check-out              | `Hotel Astoria · çıkış yarın 11:00 (Budapeşte saati)` | `Kossuth Lajos u. 19`                                   |
| Activity               | `Kolezyum turu · 09:30 (Roma saati)`                  | `Piazza del Colosseo`                                   |

Allowed in the body: route endpoints, terminal, gate, platform, address / location text. The
following **never appear** (ADR 0022): booking reference, booking URL, seat, coach, cost, party
size, phone, email, note text, description. Rules: the body uses only the allowed fields the user
filled, in the order above, and skips empty ones. An untitled transport uses its composed route
title. With nothing to put in the body, the body is `Gün 3 · 14 May Per`. Separators are `·` and
`–`, not `→`, because screen readers announce `→` as "sağ ok".

Why: a booking reference plus a surname is enough to manage many airline and hotel bookings, and
lock screens and smartwatches are seen by other people. The reference is one tap away, since
tapping the notification opens the sheet with its copy button. A per-user "show details" setting
is deferred (ADR 0022 C).

### S5 Suggested reminders (decided: ADR 0022 option B)

- Nothing is created automatically. No record exists until the user taps.
- Two touch points only: the `Önerilen` tag in the preset panel and in S3 (S2.4, S3.2), and the
  toast action after saving a new timed transport or stay (F8).
- The suggestion is a fixed table by target type (S2.4). It is not computed from user behaviour,
  history or content. There is no "smart" logic and no learning.
- Not offered for items (meals, activities, places) via toast; there it is only the tag in the
  panel. The toast would fire on every quick item add and become noise.

### S6 Tap on a notification → destination

Payload: as ADR 0020 Part 4 (`{ v, kind: 'reminder', reminderId, tripId, target, targetId }`, no
content). **The day is looked up at tap time from SQLite**, not taken from the payload, because the
item may have moved since scheduling. Works the same from warm and cold start. On a cold start the
stack is built as trips list → trip → day, so Back behaves normally.

| Situation at tap time                                             | Opens                                                                                                                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Item / transport on a day                                         | `/trips/{tripId}/days/{dayId}?open=item:<itemId>` (existing param): day + sheet open at its top (time and booking first, which is what the user needs) |
| Stay, check-in reminder                                           | check-in day `?open=stay:<stayId>`                                                                                                                     |
| Stay, check-out reminder                                          | check-out day `?open=stay:<stayId>`                                                                                                                    |
| Item moved to Fikirler (a notification delivered before the move) | Fikirler view with the sheet open (needs `open` on the ideas route, see flags)                                                                         |
| Item / stay deleted (e.g. deleted on another device before sync)  | trip overview + toast `Bu hatırlatmanın kaydı silinmiş.`                                                                                               |
| Trip deleted, or not in this account's data                       | trips list + toast `Bu seyahat bulunamadı.`                                                                                                            |
| Logged out                                                        | the normal launch (login); the tap is ignored, nothing about the target is shown                                                                       |
| Local DB still opening / migrating                                | wait for it (normal splash), then resolve                                                                                                              |

The existing DayScreen rule stays: if the record is not on that day once loaded, the request is
dropped silently.

### S7 Dev-only notification debug (`__DEV__` / `EXPO_PUBLIC_DEV_TOOLS` only)

Route `app/(app)/dev/notifications-debug.tsx`, feature `src/features/dev/notifications-debug/`.
Entry: `ListRow` on the profile screen next to `Sync Debug`: title `Bildirim Debug`, subtitle
`Planlı bildirimler ve izin durumu`, `Bug` icon, hint `Geliştirici bildirim ekranını açar`.

Top → bottom (plain, `Screen scroll`, no polish needed):

1. Status card: `İzin: granted | denied | undetermined` · `Tam zamanlı alarm: evet/hayır/—`
   (Android) · `Cihaz saat dilimi: Europe/Istanbul` · `Planlı: 12 / limit 50` ·
   `Son uzlaştırma: 14:05:22`.
2. Actions (secondary buttons): `Şimdi uzlaştır` (runs `reconcile()`), `10 sn sonra test bildirimi`
   (a one-off, not linked to any reminder), `Tümünü iptal et` (dev).
3. List of scheduled notifications ordered by fire time: fire time in device zone + UTC ISO
   (`2026-05-14 06:15 · 2026-05-14T03:15Z`), target title + type, `reminder_id` (first 8 chars),
   key (first 10). Mismatch flags in `danger`: `OS'ta yok` (in the table, not pending in the OS) and
   a separate group `Tabloda yok` (pending in the OS, unknown to the table).
4. Reminders that exist but are not scheduled, with the reason (`geçmiş`, `saat yok`, `fikirlerde`,
   `limit dışı`). This is the only place `limit dışı` appears.
5. Web: one line `Web'de bildirim planlanmaz.` and only the reason list (4).

### S8 Timeline bell indicator (decided, in scope)

Marks timeline rows that have at least one **active** reminder. Active means the reminder is visible,
its anchor has a time, the item is on a day, and its fire time is still ahead.

- **Where**: in the row card's top line (the kind badge line), right-aligned, vertically centred on
  the badge. If the card already has trailing content on that line, the bell comes first, with 8 pt
  between them. It never takes a line of its own and never pushes the title down.
- **Which rows**: item rows and transport rows (departure). Stay rows: the `Giriş` row shows it for
  check-in reminders, the `Çıkış` row for check-out reminders. Never on derived arrival rows, the
  "staying at" strip, gap rows or untimed rows (they cannot have an active reminder).
- **Size**: `Bell` 14 pt glyph in a 16 × 16 pt box, 1.5 stroke. It scales with font scale up to
  1.5× (`maxFontSizeMultiplier`-equivalent cap on the icon size), so it stays visible at large text
  without crowding the badge.
- **Colour**: `textMuted` in both themes (4.7:1 light, 5.6:1 dark on `surface`; above the 3:1 icon
  minimum). Not the accent and not a kind colour, because it is a status, not a category.
- **Notifications off** (native, permission denied or undetermined after `Şimdi değil`): the glyph
  becomes `BellOff`, same size and colour. Web: always `Bell` (the reminder will ring on the phone).
- **Count**: no number. One reminder or five look the same; the sheet has the detail.
- **Not touchable on its own**: it is part of the row; tapping the row opens the sheet as today.
- **Map / list views**: no bell in Phase 8 (timeline only).
- **Updates**: live with the same data subscription as the row (add, delete, event moved, time
  passed on the minute tick, permission change on foreground).

## Interactions

| Gesture / event                                 | Result                                                                                  | Motion                                  | Reduce motion |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------- | ------------- |
| Tap `Hatırlatma ekle`                           | Preset panel expands inline; focus moves to the first preset                            | height + opacity 200 ms `easing.enter`  | instant       |
| Tap a preset                                    | Saves; `impactLight`; toast; panel collapses (non-empty)                                | new row fades in 150 ms                 | instant       |
| Tap disabled `Hatırlatma ekle` (limit)          | Nothing; no haptic; screen reader reads the disabled state and the limit line           | —                                       | —             |
| Switch stay `Giriş` / `Çıkış` in the panel      | Fire times, order and `Önerilen` tag update                                             | list cross-fade 150 ms                  | instant       |
| Tap `Özel hatırlatma…` / a row                  | S3 opens                                                                                | modal slide (existing `FormModalShell`) | system        |
| Tap a chip / change unit in S3                  | Preview and validation update                                                           | none                                    | —             |
| Save in S3                                      | Modal closes; toast; maybe F3 dialog                                                    | existing                                | existing      |
| Toast action `…hatırlat` (F8)                   | Creates the reminder; toast text swaps to `Hatırlatma eklendi`; `impactLight`; maybe F3 | toast content cross-fade 150 ms         | instant       |
| Banner `Ayarları aç` / `İzin ver` (exact alarm) | Opens system settings / the "Alarms & reminders" page; state re-read on foreground      | —                                       | —             |
| Banner `X` (exact-alarm hint)                   | Banner collapses; flag stored                                                           | height + opacity 200 ms                 | instant       |
| Timeline bell appears / disappears              | follows data                                                                            | opacity 150 ms                          | instant       |
| Minute tick / foreground / TZ change            | `sonra` countdowns, `Senin saatinle` lines, past states and bells recompute             | none                                    | —             |

Haptics: `impactLight` on preset add and on the toast action only. No haptic on delete (the dialog is
the confirmation) and none on disabled taps.
Keyboard: in S3, the number field uses the numeric pad. `keyboardShouldPersistTaps="handled"` so
unit segments and chips work with the keyboard up. Nothing in the section is sticky; it scrolls with
the sheet.

No new dependency is implied: `Bell`, `BellOff`, `AlarmClock`, `Check`, `X` exist in Lucide, and
`Linking.openSettings()` is in React Native. `expo-notifications` itself is covered by ADR 0020.

## Accessibility

- **Section header**: role `header`. `Hatırlatma ekle`: role `button`, `accessibilityState`
  `{ expanded, disabled }`. Disabled label: `"Hatırlatma ekle, devre dışı. En fazla 5 hatırlatma
eklenebilir."`
- **Reminder row**: one accessible element, role `button`, composed label:
  `"Hatırlatma, kalkıştan 3 saat önce. 14 Mayıs Perşembe 07:15, İstanbul saati. Senin saatinle
06:15."`. If it will not ring, the reason is added: `"Geçmiş, bildirim gönderilmeyecek."` Hint
  `"Hatırlatmayı düzenler"`. `accessibilityActions`: `Düzenle`, `Sil` (Sil opens the same dialog).
- **Preset row**: label `"3 saat önce, önerilen, 14 Mayıs Perşembe 07:15."`, hint
  `"Hatırlatma ekler"`. Disabled ones read `"Ekli"` / `"Bu zaman geçti"` with `disabled` state.
  `Önerilen` is part of the label, never only visual.
- **Untimed / ideas text + `Saat ekle`**: the text is read before the button. Button hint
  `"Öğe düzenleme ekranını açar"`.
- **Segmented controls** (`Giriş/Çıkış`, units): `radiogroup` / `radio` with `selected`. A disabled
  anchor reads `"Çıkış, saat yok, devre dışı"`.
- **Chips in S3**: role `radio` within a `radiogroup` labelled `"Ne kadar önce"`; the suggested
  chip's label includes `"önerilen"`.
- **Preview** line, range error and duplicate error: `accessibilityLiveRegion="polite"`. The
  duplicate and range errors also have role `alert`.
- **Toast action (F8)**: the toast is announced (`"Eklendi. Kalkıştan 3 saat önce hatırlat
düğmesi."`). With a screen reader on, the toast stays until dismissed or 10 s, whichever is
  later than the usual 5 s (see flags).
- **Banner**: the message is read first, then the action as its own button, then `X`
  (`"Uyarıyı kapat"`) for the exact-alarm hint.
- **Timeline bell**: not a separate element. The row's composed label gets one more sentence at
  the end: `"Hatırlatma kurulu."`, or `"Hatırlatma kurulu, bildirimler kapalı."` with `BellOff`.
- **Targets** ≥ 44 pt: rows 56 pt, chips via `hitSlop` (existing `Chip`), banner `X` 44 × 44.
- **Dynamic type 200%**: preset rows stack the fire time under the label above 1.3×, and the
  `Önerilen` pill wraps under the label. Row line 2 wraps (times are never truncated). The S3 number
  field + unit control stack vertically. The timeline bell stays on the badge line, and the badge
  text wraps before the bell is dropped.
- **Colour**: `BellOff` + text reason; never colour alone. Warning text uses `text` colour with a
  `warning` icon (the `warning` hue fails 4.5:1 as body text).
- **Notifications**: titles front-load the thing and the time. No symbols that screen readers read
  oddly (see S4).

## Copy (Turkish)

| Key                    | Text                                                                                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| section                | `Hatırlatmalar` · `Hatırlatma ekle` · `Özel hatırlatma…`                                                                                                                                            |
| presets                | `1 gün önce` · `3 saat önce` · `1 saat önce` · `30 dk önce` · tag `Önerilen`                                                                                                                        |
| S3 chips               | `1 gün` · `3 saat` · `1 saat` · `30 dk` · `Tam saatinde` · `Özel süre` · units `dk` / `saat` / `gün`                                                                                                |
| rule labels            | `Kalkıştan 3 saat önce` · `Kalkış saatinde` · `Giriş · 1 gün önce` · `Çıkış · 30 dk önce` · `Giriş saatinde` · `Tam saatinde` · `2 sa 15 dk önce`                                                   |
| fire time              | `14 May Per 07:15 · İstanbul saati` · `Senin saatinle 06:15` · `2 sa 15 dk sonra`                                                                                                                   |
| won't ring             | `Geçmiş, bildirim gönderilmeyecek` · `Saat yok, bildirim gönderilmeyecek` · `Fikirlerde, bildirim gönderilmeyecek`                                                                                  |
| empty timed            | `Hatırlatma yok. Bir tanesini seç:`                                                                                                                                                                 |
| untimed item           | `Hatırlatma için önce bu öğeye saat ekle. Hatırlatmalar etkinlik saatinden önceye kurulur.` · `Saat ekle`                                                                                           |
| untimed transport      | `Hatırlatma için kalkış saati ekle.` · `Saat ekle`                                                                                                                                                  |
| untimed stay           | `Hatırlatma için giriş ya da çıkış saati ekle.` · `Giriş saati yok. Hatırlatma için saat ekle.` · `Çıkış saati yok. Hatırlatma için saat ekle.`                                                     |
| ideas                  | `Fikirlerdeki öğelere hatırlatma kurulamaz. Bir güne ve saate yerleştirince ekleyebilirsin.`                                                                                                        |
| limit                  | `En fazla 5 hatırlatma eklenebilir. Yenisi için birini sil.`                                                                                                                                        |
| editor                 | `Yeni hatırlatma` · `Hatırlatmayı düzenle` · `Neye göre` · `Giriş saatine göre` · `Çıkış saatine göre` · `Ne kadar önce` · `Bildirim: …`                                                            |
| validation             | `0 ile 7 gün arasında bir süre gir.` · `Bu hatırlatma zaten var.`                                                                                                                                   |
| past                   | `Bu zaman geçti. Hatırlatma kaydedilir ama bildirim gönderilmez.` · preset `Bu zaman geçti` · preset `Ekli`                                                                                         |
| suggested toast action | `Kalkıştan 3 saat önce hatırlat` · `Kalkıştan 1 saat önce hatırlat` · `Girişten 3 saat önce hatırlat` · `Çıkıştan 1 saat önce hatırlat`                                                             |
| pre-prompt             | `Hatırlatmalar bildirim olarak gelsin mi?` · `Uçuşundan 3 saat önce gibi, seçtiğin zamanlarda telefonun haber versin. Bildirimler internet olmadan da gelir.` · `Devam` / `Şimdi değil`             |
| permission banners     | `Bildirim izni verilmedi. Hatırlatmalar kayıtlı ama bildirim gelmeyecek.` · `İzin ver` · `Bildirimler kapalı. Hatırlatmalar kayıtlı ama bildirim gelmeyecek.` · `Ayarları aç`                       |
| exact-alarm hint       | `Bu telefonda bildirimler gecikebilir, bazen bir saate kadar. Tam zamanında gelmesi için "Alarmlar ve hatırlatıcılar" iznini aç.` · `İzin ver` · close label `Uyarıyı kapat`                        |
| web                    | `Bu tarayıcıda bildirim gönderilmez. Hatırlatmalar telefonundaki uygulamada çalışır.`                                                                                                               |
| toasts                 | `Hatırlatma eklendi` · `Hatırlatma silindi` · `Hatırlatma kaydedilemedi. Tekrar dene.` · `Bu hatırlatma başka bir cihazda silindi.` · `Bu hatırlatmanın kaydı silinmiş.` · `Bu seyahat bulunamadı.` |
| delete                 | `Hatırlatma silinsin mi?` · `Sil` / `Vazgeç`                                                                                                                                                        |
| logout addition        | `Bu cihazdaki hatırlatma bildirimleri de kapanır.`                                                                                                                                                  |
| error                  | `Hatırlatmalar yüklenemedi.` · `Tekrar dene`                                                                                                                                                        |
| timeline bell a11y     | `Hatırlatma kurulu.` · `Hatırlatma kurulu, bildirimler kapalı.`                                                                                                                                     |
| Android channel        | name `Hatırlatmalar` · description `Uçuş, rezervasyon ve giriş saatleri için hatırlatmalar`                                                                                                         |
| conflict label         | `Hatırlatma zamanı`                                                                                                                                                                                 |

## Decisions (user, 2026-12-13) — formerly open questions

1. **Reminder timing**: offset only, 0 min – 7 days (ADR 0021 Part 2 A). No fixed-date reminders.
   Untimed items and ideas cannot get reminders (explanation + `Saat ekle`).
2. **Default reminders**: suggested preset the user confirms (ADR 0022 B): the `Önerilen` tag + the
   toast action after saving a new timed transport or stay. Nothing is created automatically.
3. **Lock screen**: what / when / where only (variant A here = ADR 0022 Part 2 B). No booking refs,
   seats, costs.
4. **Max 5 reminders per event**: decided; disabled state and copy in S2.
5. **Timeline bell**: decided, in scope (S8).
6. **Per-reminder on/off (`enabled`)**: not in Phase 8. It stays `true` and is not shown anywhere.
7. **Reminders beyond the nearest-50 window**: no UI label; debug screen only.
8. **"1 gün önce" across DST**: exactly 24 h elapsed; the row shows the real time.
9. **Android exact alarms**: requested optionally (ADR 0020 a) via the dismissible hint banner.

No open questions remain for this spec.

## Flags for architect / mobile-engineer

- **ADR wording to align** (copy is owned here; the ADRs carry placeholders):
  - ADR 0021 Part 5 inactive labels `Pasif: saat yok` / `Pasif: plana eklenmemiş` → use this spec's
    `Saat yok, bildirim gönderilmeyecek` / `Fikirlerde, bildirim gönderilmeyecek`. Its editor hint
    `Hatırlatıcı için önce saat ekle` → S2 untimed copy. Conflict label `Hatırlatıcı açık` is not
    needed while `enabled` is hidden.
  - ADR 0020: channel name `Hatırlatıcılar` → `Hatırlatmalar` (id `reminders` unchanged; set it
    once, since only name/description can change later). Tap toast `Bu kayıt artık yok` → S6 copy.
    Exact-alarm hint shows in the section **and** S3 (ADR says editor only), and only after
    notification permission is granted.
  - ADR 0022 Part 2: the title zone label is **always** shown (city), not only when it differs from
    the device zone, so the notification text never depends on the device zone (and the
    deterministic key stays device-zone-free, ADR 0021). Body separators use `–`, not `→`.
  - ADR 0022 Part 1 offers the toast for new transport; this spec also offers it for new stays (per
    the user's instruction), never for plain items.
- **Max 5 per target**: enforced in the UI only (the add entry points are disabled). Recommend **no**
  server CHECK or rejection. Two offline devices can each add reminders and exceed 5, and a server
  rejection would break the push batch (7b leftover a). If the server validates at all, it should
  accept and log, not reject. "Target" = the item or the stay (a stay's check-in and check-out share
  the 5).
- **Suggested-preset table** is a pure function of target kind / transport mode / anchor
  (`suggestedOffset(target)`), unit-tested. It is used by the panel, S3 and F8. No other input.
- **F8 toast**: needs the save path to return the new record (kind, mode, anchor times) to the
  caller so the toast can build the action, plus a "toast action, longer duration when a screen
  reader is on" option in `Toast` (component change in `src/ui`; check what the existing `Geri al`
  toast already does).
- **`Banner` action prop + optional dismiss** (`action?: { label; onPress }`, `onDismiss?`),
  rendered as 44 pt text button / `X` after the message. A small component change in `src/ui`.
- **Device-local flags** `notificationPrePromptSeen`, `exactAlarmHintDismissed` (+ last seen exact
  grant, cleared on revoke): not synced, not in SQLite sync tables.
- **Timeline bell** needs a per-row "has active reminder" value from the same live query as the
  timeline (one aggregate join on reminders, not a parallel dataset), plus the notification
  permission state from the reminders provider for `BellOff`.
- **Ideas route `open` param**: `days/ideas` needs the same `?open=item:<id>` handling as
  `DayScreen` for S6.
- **`Saat ekle`** opens the existing item / transport / stay form with the time field focused (an
  `initialFocus` param on the form routes, if not present).
- **Fire-time rules**: reminders on untimed targets and on items in Fikirler are skipped (kept, not
  deleted). Transport anchor = departure only.
- **Deterministic key**: changes when any field shown in the notification text changes (ADR 0021);
  with variant A that is title, time, terminal, gate, platform, endpoints, address / location.
- **Logout**: besides `cancelAll()`, also clear already-delivered notifications from the tray so a
  stale tap from the previous account cannot happen (S6 ignores it anyway).
- **Duplicates**: the UI blocks same target + anchor + offset. Identical rows from two offline
  devices collapse into one OS notification (ADR 0021); both rows stay visible so one can be deleted.
- **Cascade**: event delete → tombstone its reminders (server; live-parent join on the device).

## Files written

- `docs/design/screens/reminders.md`
