# Screen spec — Day timeline (Phase 5)

> Status: **draft for approval**. Scope: [Phase 5](../../phases/05-itinerary-timeline.md) only.
> Visuals: keep the Stitch-aligned look of the current `days/[dayId].tsx`: white page, `PageHeader`,
> date badge, day strip, summary card, time column with coral node, rounded cards. Colours used
> here (coral `#ff6b5b`, primary `#ae3026`, teal `#006b5f`, outlineVariant `#e0bfba`) must move
> into theme tokens (STATUS "Deferred"); the spec names tokens, not hex.
> All UI copy is Turkish. Times use 24-hour format with tabular figures (`09:30`, never `09:30 AM`).

## Summary

The day screen shows the user's plan **in the user's order** (`sort_key`). Times are shown, gaps
and overlaps are marked, and untimed items sit where the user put them. Reorder by long-press drag
or by screen-reader actions. Items move between days, and to and from a trip-wide **Fikirler**
(ideas) list, keeping their wall-clock time. Only kinds `activity` and `note` can be created.

**Order rule (AGENTS rule 2).** The timeline is always rendered in `sort_key` order. The app never
sorts by time on its own and never rewrites another item's `sort_key`. Time affects only:
(a) where a **new or newly timed** item is first placed (its own key only), and (b) markers
(out-of-order, overlap, gap). The current code sorts timed items first. That breaks the rule and
must be removed.

## Flows

**F1 Quick add (day)**

1. Tap `Ekle` in the summary card, or `+ Bu güne ekle` below the last row. The add sheet opens with
   the title focused.
2. Type a title, then `Kaydet` (or the keyboard return key). Every other field is optional.
3. No start time: the item is appended to the end. With a start time: it goes after the last timed
   item whose start ≤ the new start (only the new key is generated).
4. The row fades in at its position and the list scrolls it into view. Offline works the same way
   (SQLite + outbox).

**F2 Drag reorder**

1. Long-press a card (300 ms). It lifts and haptic `impactLight` fires.
2. Drag. Other rows make room. Near the edges the list auto-scrolls.
3. Release. If the drop index is unchanged, nothing is written.
4. Otherwise compute the new `sort_key` between the new neighbours and write that one row.
5. If the item is timed and the drop is out of chronological order (see "Inconsistency"), show the
   **time prompt**:
   - `Saati koru`: the position stays and the item gets the out-of-order marker.
   - `Saati temizle`: start and end are cleared, duration is kept, and the position stays.
   - `Vazgeç`: the item springs back and nothing is written.
     Other items are never changed.
6. If the write fails, the item returns to its old slot and the toast "Sıra kaydedilemedi. Tekrar dene." appears.

**F3 Move to another day**

1. Open the detail sheet → `Başka güne taşı`, or use the accessibility action.
2. The day-picker sheet opens. Rows: `Fikirler` first, then every day as `Gün 3 · 14 May Per · Roma`
   with an item count. The current day is disabled ("Şu an bu günde").
3. Pick a target. `day_id` changes. The **wall-clock time is kept** and the date part becomes the
   target date. The end moves by the same day delta, so a span that crosses midnight stays intact.
4. Position in the target: timed items use the F1 step 3 rule; untimed items go to the end.
5. Toast "Kolezyum turu 14 Mayıs'a taşındı" with `Geri al` (5 s). Undo restores the old `day_id`,
   date and key.

**F4 Ideas (Fikirler)**

1. In the day strip, tap the `Fikirler` chip (first chip, lightbulb icon, count).
2. The same screen body shows the ideas list. It has no time column and no gaps or overlaps. Order
   is by `sort_key` and drag works.
3. Each idea card has a `Güne ekle` button that opens the day picker without the `Fikirler` row.
   Then the F3 flow runs.
4. To move a day item to ideas, use the day picker's `Fikirler` row. The time is hidden in the
   ideas list but kept. Moving the item back to a day restores the time on the new date.
5. Adding from the ideas view hides start and end. Duration is allowed.

**F5 View / edit / delete**

1. Tap a card to open the detail sheet (F5a). `Düzenle` opens the full-screen form (F5b).
2. Save writes one row and the sheet updates in place. If the time changed and the item's position
   is now inconsistent, the toast offers `Saate göre yerleştir`. Tapping it moves only this item.
   Otherwise the item stays where it is.
3. `Sil` deletes at once (tombstone), closes the sheet and shows the toast "Silindi" with `Geri al` (5 s).
   No confirm dialog: one-handed use, and undo is safe.

**Edge branches:** the item is deleted on another device while its sheet is open → the sheet
closes and the toast says "Bu öğe başka bir cihazda silindi." The day disappears after a trip-date
change → see the States section.

## Screens

### S1 Day timeline (`days/[dayId]`)

Layout, top to bottom. Only `PageHeader` is fixed; everything else scrolls.

1. **PageHeader**: trip name, subtitle `Zaman Çizelgesi`, `SyncIndicator`, `⋯` menu with
   `Gün başlığını düzenle`. The `⋯` button needs `accessibilityLabel="Gün seçenekleri"` (currently missing).
2. **Day header**:
   - Date badge `14 Mayıs 2026, Perşembe`. This is the day's calendar date, so no conversion
     applies. When `todayIn(day.timezone)` equals this date, add a `Bugün` pill (teal).
   - Title `Gün 3 — Roma`. The part after the dash is `day.title` and is omitted when null.
   - Zone line (`bodySmall`, muted), shown only when the day's zone ≠ the device zone:
     `Saatler Roma saatiyle · cihazından 2 sa ileri`. The city name comes from the IANA id. Never use
     an abbreviation.
3. **Day strip**: the `Fikirler` chip, then the day chips (existing design). The active chip is coral.
4. **Summary card**: `5 etkinlik`, the cost total per currency (`1.250,00 € · 300,00 ₺`, never
   summed across currencies), and the coral `Ekle` pill (≥ 44 pt tall).
5. **Timeline**: a vertical track at the left and rows in `sort_key` order. The last row is
   `+ Bu güne ekle` (a dashed outline row, 48 pt).

**Row anatomy (timed activity).** Time column, 54 pt wide:

- start `09:30` (`labelLarge`, 700, tabular);
- below it the end `11:00` (muted) if known;
- a coral node.

Card:

- kind badge (`Aktivite`, teal icon);
- title (`titleMedium` 700);
- description (2 lines max);
- location row (pin + text);
- footer with duration chip and cost.

There is no delete `X` on the card. Delete lives in the sheet, which also removes the 30 pt target issue.

**Time variants:**

| Data             | Time column                | Duration chip |
| ---------------- | -------------------------- | ------------- |
| start + end      | `09:30` / `11:00`          | `1 sa 30 dk`  |
| start + duration | `09:30` / `≈ 11:30` muted  | `≈ 2 sa`      |
| start only       | `09:30`                    | none          |
| duration only    | hollow node, no time       | `≈ 2 sa`      |
| none             | hollow node, no time       | none          |
| end on next date | `23:00` / `01:30 +1`       | `2 sa 30 dk`  |
| item tz ≠ day tz | time + `Paris` micro-label | —             |

**Untimed rows (decision 3)** sit inline at their `sort_key` position. They look quieter:

- hollow outline node (outline colour, 2 pt ring, no fill);
- no time text, and the track stays continuous;
- card background `surfaceContainerLow`, no shadow, same radius.

They are never grouped at the bottom.

**Gap row**: a dashed segment of the track with the muted label `1 sa 15 dk boş`. It appears
between two consecutive timed rows with no untimed row in between, when the next start − the
previous end (or start + duration) ≥ 30 min. It is not interactive. Screen readers read it in order.

**Overlap**: when two timed intervals intersect (the end is known or derived from duration), both
cards get a chip `Çakışıyor · <other title>` (warning tone, clock-alert icon) and the time column
shows a 2 pt primary bracket joining adjacent overlapping rows. Overlaps are allowed and never blocked.

**Out-of-order marker**: when a timed item's start is earlier than the previous timed row's start, or
later than the next one's, its time text turns `primary` and gets a small `↕` icon. The detail sheet
explains: "Saat sırası dışında. Sıra senin tercihin; istersen saate göre yerleştir."

**Note kind**: same row, `FileText` icon, kind badge `Not`. The card has a left 3 pt `kindNote` bar
and no cost or booking. It may have a time.

**Reserved kinds** (`place`, `meal`, `transport`, `stay_event`, including Phase 3 local-only rows)
render as a generic card with their badge. Their generic fields are editable, but the kind cannot be
chosen. The special `TransportConnector` is retired until Phase 7.

### S2 Ideas view (`Fikirler` chip active)

The header title is `Fikirler`, with the sub line "Henüz bir güne koymadığın şeyler." The summary
card shows `4 fikir` + `Ekle`. Rows have no time column: the card is full width with a drag handle
area and a `Güne ekle` text button (44 pt) bottom-right. Duration and cost show if set. A kept time
shows as muted `önceki saat 09:30`.

### S3 Item detail sheet (`Sheet`, 60% height, expandable to 92%)

From top to bottom:

1. Handle.
2. Kind badge.
3. Title (`displaySmall`).
4. Time line `09:30–11:00 · 1 sa 30 dk`, plus `Roma saati` when the zone differs from the device.
5. Out-of-order or overlap explanation, if any.
6. Description (full).
7. Location (pin; long-press copies it).
8. Cost `45,00 €`.
9. Booking block:
   - `Rezervasyon kodu` with the code in monospace-ish `titleMedium`, plus a `Kopyala` button
     (44×44). Copying fires haptic `success` and the toast "Rezervasyon kodu kopyalandı".
   - `Rezervasyonu aç` opens the URL in the system browser.
10. Status line (muted): `Henüz eşitlenmedi` while the outbox entry is pending.
11. Conflict banner, if unresolved: "Bu öğede çakışma var" + `Çöz`. This opens the ADR 0008 detail sheet.
12. Actions: `Düzenle` (primary, coral), `Başka güne taşı`, `Fikirlere taşı` / `Güne ekle`, and
    `Sil` (danger text).

### S4 Add / edit form (full-screen modal; add uses the same form as a sheet in quick mode)

Fields, top to bottom:

1. **Tür**: segmented `Aktivite` | `Not`. It is read-only for reserved kinds.
2. **Başlık\***: placeholder `Örn. Kolezyum turu`.
3. **Zaman** (hidden in ideas):
   - `Başlangıç` time field (`Saat ekle` when empty, clearable);
   - a toggle `Bitiş saati` | `Süre`;
   - for end: a time field; when end < start, the hint "Ertesi gün biter (+1)" appears and the end
     date becomes +1;
   - for duration: chips `30 dk` `1 sa` `2 sa` `3 sa` + custom (h, min).
     End without a start is not allowed: the end field is disabled until a start exists.
4. **Açıklama**: multiline, auto-growing.
5. **Konum**: plain text (`Örn. Piazza del Colosseo`). Phase 6 adds search.
6. **Ücret**: amount (decimal pad; Turkish comma accepted) + currency picker (ISO 4217, searchable).
   The currency defaults to the last one used in this trip. Amount without currency is not allowed.
   Stored as minor units using the currency's fraction digits (JPY 0, EUR 2).
7. **Rezervasyon**: `Kod` (autocapitalize characters, no autocorrect) and `Bağlantı` (URL keyboard,
   validated as http/https).

Note kind hides Ücret and Rezervasyon.

Header: `Vazgeç` on the left; `Kaydet` on the right, disabled until a title exists. Return-key
chaining goes through the fields; it depends on the TextField ref-forwarding item in Deferred.

Validation is inline, under the field, on blur. Leaving with unsaved changes asks: "Değişiklikler
kaydedilmedi. Çıkılsın mı?" with `Kaydetmeden çık` / `Düzenlemeye dön`.

**DST gap**: the time resolves forward (ADR 0004) and a notice appears under the field: "02:30 bu
tarihte yaz saati geçişi yüzünden yok; 03:30 olarak kaydedilecek."

### S5 Day picker sheet

A list sheet with one row per day: `Gün N` (labelLarge) / `14 May Per · Roma · 3 öğe` (bodySmall).
Rows are 56 pt. The current day is disabled. More than 8 days → the list scrolls with the current
day centred.

### States (S1/S2)

- **Loading**: the first SQLite read only. Skeleton: header block, day strip and 3 rows (54 pt column
  stub + card). Never shown on refresh or after a write.
- **Empty day**:
  - title `Bu gün henüz boş`;
  - text "Saatli bir plan ya da sadece bir hatırlatma ekle. Sırayı sonra sürükleyerek değiştirebilirsin.";
  - primary action `Ekle`;
  - secondary `Fikirlerden ekle (4)` when ideas exist. It opens the ideas view.
- **Empty ideas**: `Henüz fikir yok` / "Gitmek istediğin ama gününü bilmediğin yerleri buraya ekle." / `Fikir ekle`.
- **Error** (SQLite read failed): the header and day strip stay usable. In the timeline area:
  "Bu günün planı cihazdan okunamadı." + `Tekrar dene`.
- **Day missing** (removed by a date change on another device): "Bu gün artık yok. Seyahat tarihleri
  başka bir cihazda değişmiş olabilir." + `İlk güne git`.
- **Offline**: everything works, including drag, move and add. `SyncIndicator` shows the pending
  count. There is no blocking banner. `Rezervasyonu aç` stays enabled; the browser handles being offline.
- **Syncing**: only the `SyncIndicator` animation. No per-row spinners.
- **Conflict**: the global indicator (ADR 0008) plus the banner in the detail sheet. Rows do not
  reorder on their own after a pull, except when a `sort_key` comes from another device (LWW per ADR 0008).
- **Write failure**: the UI reverts and the toast "Kaydedilemedi. Tekrar dene." appears.

## Interactions

| Gesture                                     | Result                                               | Motion                                                                       | Reduce motion                |
| ------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------- |
| Tap card                                    | Detail sheet                                         | sheet 250 ms `easing.enter`                                                  | fade 150 ms                  |
| Long-press card 300 ms                      | Drag starts; `impactLight`                           | card scale 1.03, `elevation.lg`, 150 ms; origin becomes a dashed placeholder | no scale; opacity 0.9        |
| Drag over row boundary                      | Rows shift; `selection` haptic once per index change | spring (damping 20, stiffness 220)                                           | instant reflow               |
| Drag within 64 pt of viewport top/bottom    | Auto-scroll                                          | speed ∝ depth, max 14 pt/frame                                               | same (no animation involved) |
| Release                                     | Drop; `impactLight`                                  | spring to slot, scale 1.0                                                    | instant                      |
| Release on origin / drag cancelled (system) | No write                                             | spring back                                                                  | instant                      |
| Tap `Kopyala`                               | Copy ref; `notificationSuccess` haptic               | toast 200 ms in, 3 s, 150 ms out                                             | fade only                    |
| Move to day / delete                        | Row collapses; toast with `Geri al`                  | height+opacity 200 ms                                                        | opacity only                 |
| Pull down                                   | Manual sync                                          | native refresh control                                                       | —                            |

- During a drag, taps, sheet opening and the day strip are disabled. Only one drag at a time.
  Horizontal movement is ignored, because drag across days is out of scope.
- Every touchable has press feedback, scale 0.98, via `PressableScale`.
- **Flag for architect**: needs a drag-reorder solution with auto-scroll (decision #1). Other flags: a
  native time picker (`@react-native-community/datetimepicker` or a masked text field), a `Toast`/
  snackbar component (new, no dependency) and `expo-clipboard` / `expo-haptics` if not already present.

## Accessibility

- **Row**: one accessible element (`accessible`, role `button`). Its composed label:
  `"09:30–11:00, Kolezyum turu, Aktivite, 1 saat 30 dakika, Piazza del Colosseo. Saat çakışıyor: Öğle yemeği."`
  For untimed rows: `"Saatsiz, Kolezyum turu, Aktivite"`.
  Hint: `"Ayrıntılar için iki kez dokun. Taşıma seçenekleri eylemler menüsünde."`
- **Row `accessibilityActions`**: `activate` (detail), `Yukarı taşı`, `Aşağı taşı`, `Başka güne
taşı`, `Fikirlere taşı`, `Düzenle`, `Sil`. Omit move up on the first row and move down on the
  last. Move up/down swaps with the neighbour by writing only this item's key. If that makes the
  time inconsistent, the F2 prompt appears as an accessible alert.
  Announce `"Kolezyum turu taşındı, 5 öğeden 3."`.
- **Drag handle**: the long-press gesture is hidden from screen readers. The actions are the alternative.
- **Gap row**: a text element `"1 saat 15 dakika boş"`. Markers are included in the row label, not colour-only.
- **Focus order**: header, day header, day strip, summary, rows, add row. After a sheet closes, focus
  returns to the row that opened it. After a move or delete, focus goes to the next row.
- **Targets**: all ≥ 44 pt. The `Kopyala`, `Güne ekle` and `⋯` buttons use `hitSlop` as needed.
- **Dynamic type at 200%**: the time column grows to fit (min 54 pt) and the card text wraps. Chips
  wrap to the next line. Only `labelSmall` micro-labels use `maxFontSizeMultiplier={1.5}`.
- **Contrast**: muted text `#59413e` on white passes. The coral `#ff6b5b` fails 4.5:1 with white text
  at label sizes. Coral fills with white text need ≥ 18 pt bold or a darker shade (`primary`) — **flag**.
- **Day chips**: role `tab`, `accessibilityState.selected`, label `"Gün 3, 14 Mayıs"` / `"Fikirler, 4 öğe"`.

## Copy

| Key               | Turkish                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| time prompt title | `Saat sırası bozuluyor`                                                                                            |
| time prompt body  | `"Kolezyum turu" 09:30'da, ama 11:00'deki öğenin altına koydun. Saati ne yapalım?`                                 |
| buttons           | `Saati koru` · `Saati temizle` · `Vazgeç`                                                                          |
| moved             | `14 Mayıs'a taşındı` · `Fikirlere taşındı` · `Geri al`                                                             |
| reorder failed    | `Sıra kaydedilemedi. Tekrar dene.`                                                                                 |
| copied            | `Rezervasyon kodu kopyalandı`                                                                                      |
| validation        | `Başlık gerekli` · `Saat 00:00–23:59 arasında olmalı` · `Para birimi seç` · `Geçerli bir bağlantı gir (https://…)` |
| deleted remotely  | `Bu öğe başka bir cihazda silindi.`                                                                                |
| duration          | `45 dk` · `1 sa 30 dk` · `≈ 2 sa` (screen reader: `yaklaşık 2 saat`)                                               |

## Decisions

> **Decided by the user on 2026-11-19:** option A for #2, #3 and #4 (all recommended options below).

**#2 Timed item dropped out of time order**

- A. Prompt `Saati koru` / `Saati temizle` / `Vazgeç`. The user decides, and only the moved item
  changes. **Recommended.**
- B. Accept silently and show only the out-of-order marker. Faster, but the user may not notice.
- C. Snap back to the chronological slot. This blocks the user's intent and violates "the user decides".
- D. Like A, plus `Saati değiştir`, which opens the time field. More flexible, but adds a fourth button.

**#3 Untimed items among timed ones**

- A. Inline at the `sort_key` position, with a hollow node and a flatter card. **Recommended.**
- B. Grouped in a section "Saatsiz" at the end. Simpler, but it loses the user's order.
- C. Inline with an inferred "between 10:00 and 12:00" label. Looks "smart"; rejected.

**#4 Move to another day**

- A. Detail sheet / row action → day-picker sheet, with `Fikirler` as a target and a 5 s undo.
  **Recommended.**
- B. A + drag onto a day chip while dragging (stretch). More gesture conflict risk; defer.
- C. Swipe a row → day picker. Swipe conflicts with long-press-drag and is less discoverable.

**Ideas placement (sub-decision of #4)**

- A. A `Fikirler` chip in the day strip using the same list. **Recommended.**
- B. A section in the Overview tab.
- C. A collapsible tray under each day. Needs cross-list drag.

## Open questions

1. Moving an item to a day whose timezone differs: should it adopt the target day's zone? The
   recommendation is yes when the item zone equals the source day zone, otherwise keep it. Architect
   to confirm.
2. Should ideas keep the old start time (recommended, shown muted) or clear it on unscheduling?
3. The `tags` field exists locally but not in schema v1 or this phase. Drop it from the UI?
4. Activity colour: the tokens table says `#C4A43A`, but the Stitch screens use teal. Keep teal and
   update the tokens?

## Files written

- `docs/design/screens/day-timeline.md`
