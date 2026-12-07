# Screen spec — Transport, stays, food, notes, trip overview (Phase 7)

> Status: **draft for approval**. Scope: [Phase 7](../../phases/07-bookings-notes.md) as edited
> 2026-11-20: **no place linking, no place-level notes** (both move to Phase 6). Notes live on
> trip, day, item, transport and stay.
> Visual language, tokens, Turkish copy, 24 h tabular times, `TimelineRow` / `ItemFormModal` /
> `ItemDetailSheet` / `DayPickerSheet` / `Toast` patterns: as in [day-timeline.md](day-timeline.md).
> Zones follow ADR 0013: **no timezone picker anywhere**. A zone always comes from a day or from a
> city in the bundled `CITIES` list.

## Summary

Three new record types become first-class on the day timeline: **Ulaşım** (one leg, two zones),
**Konaklama** (one stay, two generated rows plus derived "staying here" context) and **Yeme &
içme** (a meal item with a few extra fields). **Notlar** attach to five levels and can be pinned to
the overview. The overview becomes the trip's home: what's next, where you sleep, how you move,
each day at a glance. Nothing here suggests or arranges plans. Every derived view (arrival row,
"staying at" strip, next events, night gaps) is computed from stored records and never stored.

## Flows

**F1 Add from a day (entry point).**

1. `Ekle` (summary card) or `+ Bu güne ekle` opens the **kind picker sheet** (S1).
2. Tiles: `Aktivite`, `Yeme & içme`, `Ulaşım`, `Konaklama`, `Not`. In the Fikirler view, only
   `Aktivite`, `Yeme & içme` and `Not` show (transport and stays need dates).
3. `Aktivite` / `Yeme & içme` / `Not` → `ItemFormModal` with the kind preset (the kind chips in the
   form now offer these three). `Ulaşım` → transport form (S3) with the departure day = this day.
   `Konaklama` → stay form (S5) with check-in = this day.
4. Save writes SQLite + outbox in one transaction (offline identical). Toast `Eklendi`, the new row
   scrolls into view. Placement follows day-timeline F1 step 3 (only the new key is generated).

**F2 Add transport.**

1. Pick the mode (segmented, defaults to `Uçak`). Fields re-layout per mode (decision #1, table
   below). Values typed in fields that a mode hides are kept in form state until save, then dropped.
2. **Kalkış**: day (defaults to the current day; tap opens `DayPickerSheet` without Fikirler), time
   (masked `HH:mm`), city (S4 city field; defaults to the day's city), name + code (decision #2).
3. **Varış**: city (defaults to the departure city), time, name + code. The **arrival date** is
   shown as a chip row `−1` · `Aynı gün` · `+1` · `+2`. Default = the offset that gives the shortest
   non-negative duration across the two zones (pure function; the user can change it). It is a
   validation default, not a suggestion: it never touches anything else.
4. A live readout under the arrival block: `Süre: 2 sa 40 dk` (instants via `toInstant`). If the
   arrival instant is before the departure instant: inline error `Varış kalkıştan önce olamaz.
Tarihi ya da saati kontrol et.` and `Kaydet` stays enabled but fails validation.
5. Save → one item (`kind=transport`) on the departure day + its transport detail row. If the arrival
   date is a trip day other than the departure day, a derived arrival row appears there (F4).
6. Branches: no times at all is valid ("train to Florence, time TBD") → untimed row. Arrival time
   without departure time is not allowed (field disabled, as in Phase 5). Arrival date outside the
   trip range is allowed; no derived row is shown (no day to show it on), the overview still lists it.

**F3 Edit / delete transport.** Tap the row → transport detail sheet (S6) → `Düzenle` (S3 prefilled)
or `Sil` → confirm dialog (consistent with the shipped Phase 5 delete): `Bu ulaşım silinsin mi?`
· body `Notları da silinir.` when notes exist · `Sil` / `Vazgeç`. Changing the departure day moves the
item to that day (F3 rules of day-timeline: only its own key).

**F4 Derived arrival row.** Computed while rendering a day: for every transport whose arrival local
date = this day's date and ≠ its departure day's date. Never written to SQLite, never in the outbox,
never draggable, no move actions. Tap → the same transport detail sheet (S6), scrolled to the arrival
block, with a line `Kalkış: 14 May Per, Gün 3` and a `Kalkış gününe git` button.

**F5 Add / edit a stay.** S5 form. Save writes the stay + two `stay_event` items (check-in on the
check-in day, check-out on the check-out day) in one transaction. Initial placement: timed → F1
step 3 rule; untimed check-in → end of day, untimed check-out → start of day (only these keys).
Editing the dates moves the two items (their own keys only). The two rows can be reordered like any
row, but `Başka güne taşı`, `Fikirlere taşı` and per-row `Sil` are replaced by `Konaklamayı düzenle`:
the day is a property of the stay. Delete from the stay sheet: dialog `Hotel Astoria silinsin mi?`
· `Giriş ve çıkış kayıtları ve 2 not da silinir.` · `Sil` / `Vazgeç`.

**F6 Notes.** Every target surface has a `Notlar` section (S8). `Not ekle` → note editor (S9) →
`Kaydet`. Tap a note → editor prefilled. `Sil` in the editor → dialog `Not silinsin mi?` (no undo
exists, see STATUS deferred). Pin toggle in the editor or via long-press menu on the note card
(`Sabitle` / `Sabitlemeyi kaldır`). Offline: identical. Target deleted on another device while the
editor is open → editor closes, toast `Bu notun bağlı olduğu kayıt başka bir cihazda silindi.`

**F7 Overview "next".** Opening the overview computes "next" from local data and the device clock
(S10 §3). No network involved; offline behaves the same. Re-computes every minute while visible and
on foreground.

## Decisions

> **Decided by the user on 2026-11-21:** option A for #1, #2 and #3 (see ADR 0016 and 0017).

**#1 Transport form per mode**

- A. **One form, mode segmented control, fields shown/hidden per mode** (table below).
  **Recommended.** One component, one validation path; switching mode mid-entry keeps typed values.
- B. A separate screen per mode. Clearest labels, but five near-duplicate forms to maintain and test.
- C. One form showing every field for every mode. Simplest, but a bus ticket shows `Terminal` and
  `Kapı`; noisy one-handed.

| Field (label per mode)                | Uçak                                                                           | Tren        | Otobüs         | Feribot        | Araç / Diğer |
| ------------------------------------- | ------------------------------------------------------------------------------ | ----------- | -------------- | -------------- | ------------ |
| Kalkış/varış city (zone)              | ✓                                                                              | ✓           | ✓              | ✓              | ✓            |
| Endpoint name                         | `Havalimanı`                                                                   | `İstasyon`  | `Otogar/durak` | `Liman`        | `Yer`        |
| Endpoint code (optional)              | `IATA` (3)                                                                     | `Kod` (≤ 8) | —              | —              | —            |
| Carrier                               | `Havayolu`                                                                     | `Şirket`    | `Firma`        | `Firma`        | —            |
| Number                                | `Uçuş no`                                                                      | `Tren no`   | `Sefer no`     | `Sefer no`     | —            |
| Terminal                              | ✓                                                                              | —           | —              | —              | —            |
| Boarding point (`gate` column)        | `Kapı`                                                                         | `Peron`     | `Peron`        | `İskele`       | —            |
| Coach                                 | —                                                                              | `Vagon`     | —              | —              | —            |
| Seat                                  | `Koltuk`                                                                       | `Koltuk`    | `Koltuk`       | `Koltuk/kabin` | —            |
| Class (free text, **new field**)      | `Kabin`                                                                        | `Sınıf`     | —              | `Sınıf`        | —            |
| Booking ref + link, cost, description | ✓                                                                              | ✓           | ✓              | ✓              | ✓            |
| Title                                 | optional — empty stores the composed route title `TK1035 İstanbul → Budapeşte` |

Rarely-used fields (terminal, kapı/peron, vagon, class, link, description) sit in a collapsed
`Diğer ayrıntılar` group, expanded automatically when any of them has a value.

**#2 Airport / station input**

- A. **Free text name + optional short code field**, plus the city field (from `CITIES`) that
  supplies the zone. **Recommended.** Offline, no dependency, works for tiny stations and ferry
  piers. Flight code is uppercased and validated `^[A-Z]{3}$`; other codes `^[A-Z0-9]{2,8}$`.
- B. Bundled static airport dataset (~4–6k commercial airports, ~200–400 KB) with search; the
  airport sets name, code and zone in one pick. Nicer for flights, but needs an ADR (data source,
  licence, updates) and does nothing for trains/buses.
- C. Code only. Fast for frequent flyers, useless for stations and for screen-reader output.

**#3 Notes format**

- A. **Plain text**: line breaks kept, `http(s)://` URLs and phone numbers made tappable by a tiny
  in-house regex, long-press copies the whole note. **Recommended.** Reads the same on every
  surface, nothing to learn, no parser dependency, safe for 3-way merge (text field).
- B. Light markdown subset (bold, bullet lists, links) rendered. Richer, but needs a renderer
  (dependency or custom parser), a preview mode, and raw `**` shows up in previews and screen readers.
- C. Plain text + toggleable checklist lines (`- [ ]`). Useful for packing, but a hidden syntax and
  a toggle means a write per tap; better as its own feature later.

Stored text is raw in every option, so moving from A to B later is non-breaking.

## Screens

### S1 Kind picker sheet

`Sheet`, content height. Title `Ne eklemek istiyorsun?`. A 2-column grid of tiles (min 72 pt tall,
full width / 2): kind-colour icon in a 40 pt tinted circle + label. Order: Aktivite, Yeme & içme,
Ulaşım, Konaklama, Not (Not spans the last row). Role `button`, label = tile text, hint for
Konaklama: `Giriş ve çıkış günlerini seçeceksin`.

### S2 Day timeline — new row types (extends day-timeline S1)

**Transport row (departure day).** Time column: `22:30` / `07:05 +1` (muted end, `+1` in `labelSmall`
superscript style, same tone). Zone micro-label under a time only when its zone ≠ the day's zone
(`Budapeşte`). Card:

1. Badge with mode icon (Lucide `Plane`, `TrainFront`, `Bus`, `Ship`, `Car`, `Route`) and mode name.
2. Route line, `titleMedium` 700: codes if both set (`IST → BUD`), else endpoint names, else cities.
3. Secondary (`bodySmall`, muted): `İstanbul Havalimanı → Budapeşte Ferenc Liszt` (only if names
   add information beyond line 2).
4. Meta row: `Turkish Airlines TK1035` · clock `2 sa 40 dk` · seat chip `14C`.
5. Booking ref row: `PNR ABC123` + a 44×44 copy icon button (one tap from the timeline; the copy
   button is the only nested touchable in a row).
   Left 3 pt `kindTransport` bar, same as the note bar.

**Westbound / "arrives before it departs".** Times always show in their own zones, so
`21:00` / `08:00` (AKL → HNL, same date) is correct. The card adds an info line (info icon,
muted): `Yerel saatle kalkıştan önce varıyor · süre 11 sa`. Not a warning colour; it is valid.
For `−1` the end label reads `08:00 −1`.

**Derived arrival row (arrival day).** Position: computed, never stored; it is rendered just before
the first timed row whose start instant is later than the arrival instant; untimed rows keep their
stored positions; if none is later, it goes last. Visual: hollow node with a 2 pt `kindTransport`
ring; card `surfaceTint`-like flat background (`withOpacity(kindTransport, 0.06)`), **dashed** 1 pt
`kindTransport` border, no shadow, no drag affordance. Content: badge `Varış` (`PlaneLanding` /
`ArrowDownToLine` icon), title `IST → BUD`, line `14 May Per kalktı · TK1035`, booking copy button.
Reorder maths (drag, move up/down) skip derived rows: neighbours are computed from stored rows only.

**Stay rows.** `stay_event` items: badge `Giriş` (`BedDouble` + `LogIn`) / `Çıkış` (`LogOut`),
title = stay name, secondary = address (1 line), booking copy button, left bar `kindStayEvent`.

**"Staying at" strip (derived).** On days with check-in date < day date < check-out date, a full-width
strip between the day header and the timeline (not a row, not in the drag list):
`BedDouble` icon · `Hotel Astoria'da kalıyorsun` · muted `Gece 2/4`. Background
`withOpacity(kindStayEvent, 0.10)`, radius `lg`, min 48 pt, chevron. Tap → stay sheet (S7).
Two overlapping stays → two strips. The check-in and check-out days show no strip (their rows say it).

**Meal row.** Badge `Yeme & içme` with the meal-type icon (`Coffee`, `Croissant`, `UtensilsCrossed`,
`Wine`, `Cookie`) and label `Akşam yemeği`; title = name; meta: `4 kişi` · `≈ 120,00 €` · booking
copy button if a ref exists.

**Day notes strip.** If the day has `Note` records (target = day), a row under the day header:
`StickyNote` icon · first line of the newest note · muted `+1 not`. Tap → S8 in a sheet.

### S3 Transport form (full-screen modal, `ItemFormModal` chrome)

Header `Vazgeç` · `Yeni ulaşım` / `Ulaşımı düzenle` · `Kaydet` (enabled always; nothing but the mode
is required). Top → bottom: mode segmented (6 options, scrolls horizontally at large text, each 44
pt) · `Kalkış` block (day chip, time, city, endpoint name + code on one row: name flex 1, code 88 pt)
· `Varış` block (city, date-offset chips, time, endpoint name + code) · `Süre` readout ·
carrier + number on one row · seat · `Diğer ayrıntılar` group · `Ücret` · `Rezervasyon` (kod,
bağlantı) · `Başlık` (optional, placeholder shows the composed title) · `Açıklama`.

Validation (inline on blur): `Saat 00:00–23:59 arasında olmalı`, `Varış kalkıştan önce olamaz…`,
`IATA kodu 3 harf olmalı (örn. IST)`, `Kod en fazla 8 harf ya da rakam olabilir`, currency/link as
Phase 5. DST gap notice under the affected time (each zone separately). Unsaved-changes dialog as
Phase 5.

### S4 City field (shared by S3 and, later, anything that needs a zone)

Looks like a `TextField` showing `Budapeşte · Macaristan`. Tap → full-height search sheet using
`searchCities` (diacritic-insensitive). Above results, quick chips: the trip's destination cities in
trip order, then `Aynı şehir` (copies the departure city) on the arrival field. Row: city name,
country, muted `UTC+1 · şu an 14:05` (the current time there helps the user confirm the right zone).
Empty search result: `"Zalakaros" listede yok. Aynı saat dilimindeki büyük bir şehri seç (örn. Budapeşte).`
Selecting sets the zone only; the endpoint name field stays free text.

### S5 Stay form (full-screen modal)

`Ad*` (placeholder `Örn. Hotel Astoria`) · `Adres` (multiline, 3 lines) · `Giriş` row: day chip
(`12 May Sal · Gün 1`, opens DayPickerSheet) + time (optional, `Saat ekle`) · `Çıkış` row: day chip
(must be after check-in; days ≤ check-in disabled with `Girişten sonra olmalı`) + time · live line
`4 gece` · `Ücret` (total for the stay; label `Toplam ücret`) · `Rezervasyon` (kod, bağlantı) ·
collapsed `İletişim` (telefon, e-posta, web sitesi). Zones: check-in uses the check-in day's zone,
check-out the check-out day's zone (no city field). Same-day check-in/out is rejected:
`Çıkış en az bir gece sonra olmalı.`

### S6 Transport detail sheet

Badge (mode) · title (route) · two-column departure/arrival block:
`Kalkış` / `14 May Per` / `22:30` (`displaySmall`, tabular) / `İstanbul saati` / `İstanbul Havalimanı
(IST)` / `Terminal 1 · Kapı F4`; `Varış` / `15 May Çar` / `07:05` + `+1` chip / `Budapeşte saati` /
… . Between them a horizontal line with `7 sa 35 dk` centred. Then: carrier/number, seat/coach/class
as a definition list; booking block (Phase 5 S3 item 9); `Notlar` (S8); status/conflict lines
(Phase 5 S3 10–11); actions `Düzenle`, `Kalkış gününe git` (from a derived row), `Sil`.
When the device zone ≠ the departure or arrival zone, add a muted line under that time:
`Senin saatinle 20:30`.

### S7 Stay detail sheet

Badge `Konaklama` · name · address (long-press copies; `Adresi kopyala` button 44 pt) · date block
`12 May Sal 15:00 → 16 May Cmt 11:00 · 4 gece` · `Toplam 480,00 €` · booking block · contact rows
(tap phone → dialer, e-mail → mail app, web → browser) · `Notlar` · `Düzenle` / `Sil`.

### S8 Notes section (component, used on overview, day, item/transport/stay sheets)

Header `Notlar` (`titleSmall`, role header) + count + text button `Not ekle` (44 pt). Note card:
body `bodyMedium`, up to 6 lines then `Devamını göster`; pin icon top-right when pinned; footer
muted `Düzenlendi 14 May 09:12` (device zone; it is an instant) + `Henüz eşitlenmedi` when pending.
Empty: one muted line `Henüz not yok.` + the `Not ekle` button (no illustration in sheets).

### S9 Note editor (full-screen modal)

Header `Vazgeç` · `Yeni not` / `Notu düzenle` · `Kaydet` (disabled while empty). Context line
(muted): `Gün 3 · 14 May` / `Uçuş TK1035` / `Hotel Astoria` / `Seyahat`. Multiline field, autofocus,
grows to fill, max 10 000 chars (counter appears after 9 000). Toggle `Genel bakışta sabitle`. `Sil`
(danger text) at the bottom in edit mode. Unsaved-changes dialog as Phase 5.

### S10 Trip overview (`(tabs)/overview`) — complete

Scrolls; only `PageHeader` is fixed. Sections are omitted (not shown empty) when the trip has no
data for them, except where noted.

1. **Header block.** Date range `12–18 Mayıs 2026` · `7 gün` · status chip (`Yaklaşıyor` /
   `Devam ediyor` / `Tamamlandı`, evaluated in the trip's zone). Destination line:
   `İstanbul → Budapeşte → Viyana` (trip order). `SyncIndicator`.
2. **Today shortcut** (only while ongoing): a full-width 56 pt button `Bugün · Gün 3 →` using
   `todayIn(primary_timezone)`; if that date is not a trip day, hidden.
3. **Sıradaki** (next upcoming). Candidates: timed items (start), transport departures, stay
   check-ins and check-outs (their items), all converted to instants with their own zones; arrivals
   are not separate candidates (they belong to the in-progress state). `now` = device clock instant,
   which is zone-independent, so the result is correct offline and in any device zone.
   - In progress first: a transport with depart ≤ now < arrive → `Yoldasın · TK1035 · varış 07:05
Budapeşte saati`.
   - Then the next 3 candidates with instant > now, ordered by instant (presentation only).
   - Each row: kind icon, title, `Yarın 07:05` (relative day computed in the **event's** zone:
     `Bugün` / `Yarın` / `16 May Cmt`), zone label when ≠ device zone, and `2 sa 15 dk sonra` when
     < 24 h. Booking copy button for transport/stay/meal with a ref. Tap → the item's day, sheet open.
   - Before the trip: same list, plus `12 gün sonra başlıyor` above it. No timed events left: muted
     `Kalan saatli plan yok.` After the trip: section replaced by `Seyahat tamamlandı.`
   - Untimed items never appear here (they have no "when").
4. **Sabitlenmiş notlar**: pinned notes from every level, newest edit first, each with its source
   label (`Gün 3`, `Uçuş TK1035`, `Hotel Astoria`, `Seyahat`), 4-line preview. Tap → editor.
5. **Konaklama**: one row per stay in check-in order: name, `12–16 May · 4 gece`, copy button.
   Night coverage line computed from stays: `16–17 May gecesi için konaklama yok` (muted info, one
   line per gap run; no suggestion attached). Always shown with `Konaklama ekle` (opens S5 with the
   first uncovered night as check-in, or day 1). Empty: `Henüz konaklama yok.`
6. **Ulaşım**: one row per leg ordered by departure instant: mode icon, `IST → BUD`,
   `14 May 22:30 → 07:05 +1`, copy button. Always shown with `Ulaşım ekle`. Empty: `Henüz ulaşım yok.`
7. **Günler**: one row per day (min 56 pt): `Gün 3 · 14 May Per · Budapeşte` / `5 öğe · 09:30'da
başlıyor` + small icons for transport (plane) and stay events; today highlighted with the `Bugün`
   pill. Tap → day. Trips > 14 days: first 7 + `Tüm günler (21)` expand.
8. **Seyahat notları**: S8 with target = trip.
9. Trip actions (existing): `Düzenle`, `Seyahati sil` (dialog body adds `ulaşım, konaklama ve notlar`).

## States (all new surfaces)

| Surface          | Loading (first SQLite read only)          | Empty                                    | Error (read failed)                                      |
| ---------------- | ----------------------------------------- | ---------------------------------------- | -------------------------------------------------------- |
| Overview         | skeleton: header, 3-row card ×2, day rows | first-use: S10 shows all add rows + text | `Seyahat cihazdan okunamadı.` + `Tekrar dene` (existing) |
| Overview section | inherits page skeleton                    | see S10 per section                      | section-local `Bu bölüm yüklenemedi.` + `Tekrar dene`    |
| Detail sheets    | none (data already in list)               | n/a                                      | sheet closes + toast `Kayıt okunamadı.`                  |
| Forms            | prefill from row (sync)                   | n/a                                      | save failure: `Kaydedilemedi. Tekrar dene.` (form stays) |
| Notes section    | 2 text skeleton lines                     | `Henüz not yok.`                         | `Notlar yüklenemedi.` + `Tekrar dene`                    |

- **Offline**: every surface works fully (all data local, no online-only action in this phase).
  `Rezervasyonu aç` and contact links stay enabled; the OS handles connectivity.
- **Syncing / pending**: `SyncIndicator` only; per-record `Henüz eşitlenmedi` in sheets/note cards.
- **Conflict**: ADR 0008 banner in S6/S7/S9 + global indicator. New field labels for the conflict
  sheet: `Kalkış saati`, `Varış saati`, `Kalkış şehri`, `Varış şehri`, `Havayolu/Şirket`,
  `Sefer no`, `Koltuk`, `Giriş`, `Çıkış`, `Adres`, `Öğün`, `Kişi sayısı`, `Not metni`, `Sabitlenmiş`.
- **Remote delete while open**: sheet/form closes, toast `Bu kayıt başka bir cihazda silindi.`
- **Permission denied**: none in this phase (clipboard and haptics need no permission).

## Food (meal items)

`ItemFormModal` with kind `Yeme & içme`, extra fields after Başlık:

- `Öğün` chips: `Kahvaltı`, `Brunch`, `Öğle`, `Akşam`, `Kahve`, `Atıştırmalık`, `İçki` (optional,
  single select, tap again to clear). Title placeholder `Örn. Café Central`.
- Zaman: the item's start time **is** the reservation time (label `Saat / rezervasyon saati`).
- `Kişi sayısı`: stepper 1–30, 44 pt − / + buttons, empty by default (`Belirtilmedi`).
- `Web sitesi` (URL keyboard, http/https), `Konum` (free text; place link comes in Phase 6).
- `Tahmini ücret` (the item cost field, relabelled for meals) and `Rezervasyon` (kod, bağlantı).

## Interactions

| Gesture                                | Result                                      | Motion                       | Reduce motion |
| -------------------------------------- | ------------------------------------------- | ---------------------------- | ------------- |
| Tap copy button (row, sheet, overview) | Copies ref; `notificationSuccess`; toast    | toast as Phase 5             | fade only     |
| Tap derived arrival row / stay strip   | Opens S6 / S7                               | sheet 250 ms `easing.enter`  | fade 150 ms   |
| Long-press derived row / strip         | Nothing (no drag)                           | —                            | —             |
| Change mode in S3                      | Fields re-layout; values kept in form state | height + opacity 200 ms      | instant       |
| Tap date-offset chip                   | Arrival date and `Süre` readout update      | readout cross-fade 150 ms    | instant       |
| Toggle pin                             | Writes `pinned`; `impactLight`              | pin icon scale 0.9→1, 150 ms | instant       |
| `Devamını göster`                      | Note expands in place                       | height 200 ms                | instant       |
| Overview "next" minute tick            | Relative labels update silently             | none                         | —             |

No new dependency is implied: Lucide icons, `expo-clipboard`, `expo-haptics`, `Sheet`, `Dialog`,
`Toast` exist. Tappable URLs/phones in notes = in-house regex + `Linking`.

## Accessibility

- **Transport row label** (one element): `"Uçuş, TK 1035, İstanbul'dan Budapeşte'ye. Kalkış 22:30
İstanbul saati. Varış ertesi gün 07:05 Budapeşte saati. Süre 7 saat 35 dakika. Koltuk 14C."`
  `+1` → `ertesi gün`, `+2` → `2 gün sonra`, `−1` → `bir önceki gün`. Westbound adds
  `"Yerel saatle kalkıştan önce varıyor."` Codes are not read; names/cities are (codes are noise
  in speech). Booking refs are spoken spaced: `"Rezervasyon kodu A B C 1 2 3"`.
- **Copy button inside a row**: separate focusable element after the row, label
  `"Rezervasyon kodunu kopyala"`, plus the same as a row `accessibilityAction` (`Kodu kopyala`).
- **Derived arrival row**: role `button`, label starts with `"Varış, önceki günden:"`, hint
  `"Ulaşım ayrıntılarını açar"`; it has no move actions and is skipped in `"5 öğeden 3"` counts.
- **Stay strip**: role `button`, label `"Hotel Astoria'da kalıyorsun, 4 geceden 2. gece"`.
- **Stay rows**: actions `Yukarı taşı`, `Aşağı taşı`, `Konaklamayı düzenle` (no move-to-day, no delete).
- **Date-offset chips**: `radiogroup` semantics (role `radio`, `selected`), labels
  `"Bir önceki gün"`, `"Aynı gün"`, `"Ertesi gün"`, `"2 gün sonra"`. `Süre` readout is a live region
  (`accessibilityLiveRegion="polite"`).
- **Mode control**: role `tablist`/`tab` with `selected`. Hidden fields are unmounted, not just
  invisible, so focus order stays clean.
- **Notes**: card label = full body (not truncated) + `"Sabitlenmiş"` when pinned; actions
  `Düzenle`, `Sabitle`/`Sabitlemeyi kaldır`, `Sil`.
- **Overview "next" rows**: `"Yarın 07:05 Budapeşte saati, 2 saat 15 dakika sonra, Varış… "`;
  section headers are `header` role for rotor navigation.
- **Targets** ≥ 44 pt everywhere (chips, copy buttons, steppers, offset chips). **Dynamic type
  200%**: S3 name+code row and carrier+number row stack vertically above 1.3×; S6 two-column
  departure/arrival block stacks; time column grows (min 54 pt). `+1` keeps
  `maxFontSizeMultiplier={1.5}` only as a visual; its meaning is in the label.
- **Contrast / colour**: kind is never colour-only (icon + label). `kindMeal #E8843A` on white is
  ~2.6:1, below 3:1 for essential icons — see token flag below.

## Copy (Turkish)

| Key                  | Text                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| kind picker          | `Ne eklemek istiyorsun?`                                                                                          |
| modes                | `Uçak` · `Tren` · `Otobüs` · `Feribot` · `Araç` · `Diğer`                                                         |
| arrival chips        | `−1` · `Aynı gün` · `+1` · `+2`                                                                                   |
| westbound info       | `Yerel saatle kalkıştan önce varıyor · süre 11 sa`                                                                |
| derived row          | `Varış` · `14 May Per kalktı`                                                                                     |
| stay strip           | `Hotel Astoria'da kalıyorsun` · `Gece 2/4`                                                                        |
| stay nights          | `4 gece` · `Çıkış en az bir gece sonra olmalı.`                                                                   |
| night gap            | `16–17 May gecesi için konaklama yok`                                                                             |
| empty overview parts | `Henüz konaklama yok.` · `Henüz ulaşım yok.` · `Henüz not yok.` · `Kalan saatli plan yok.`                        |
| in transit           | `Yoldasın · TK1035 · varış 07:05 Budapeşte saati`                                                                 |
| deletes              | `Bu ulaşım silinsin mi?` · `Hotel Astoria silinsin mi? Giriş ve çıkış kayıtları da silinir.` · `Not silinsin mi?` |
| copy                 | `Rezervasyon kodu kopyalandı` · `Adres kopyalandı` · `Not kopyalandı`                                             |
| city not found       | `"Zalakaros" listede yok. Aynı saat dilimindeki büyük bir şehri seç (örn. Budapeşte).`                            |
| validation           | `Varış kalkıştan önce olamaz. Tarihi ya da saati kontrol et.` · `IATA kodu 3 harf olmalı (örn. IST)`              |

## Open questions (for the user)

1. Should the day-level **Note record** and the existing timeline item of kind `Not` both exist?
   Recommendation: yes. The item is a positioned entry in the plan ("15:00 call the host"); the day
   note is unpositioned context ("Museums closed on Mondays"). The UI keeps them visually distinct
   (strip vs row).
2. Stays that begin before or end after the trip dates: allow (no rows shown outside the range) or
   restrict to trip days? Recommendation: restrict in Phase 7; revisit with real use.
3. Offer `Araç` (car) as a mode now or fold it into `Diğer`? Recommendation: offer it; it costs one chip.

## Flags for architect (data model)

- **Single source for transport times**: use the item's `start_local/start_tz` (departure) and
  `end_local/end_tz` (arrival, with `end_tz ≠ start_tz` allowed) instead of duplicating
  `depart_*`/`arrive_*` in `transport`. Same for meals: `reservation_local/tz` duplicates the item
  start, and `reservation_ref` duplicates `booking_ref` → recommend dropping both.
- `transport.day_id` derivation: the item's `day_id` = the departure date's day; editing the
  departure day moves the item.
- **New field**: `transport.travel_class` (text ≤ 50, nullable). `gate` reused with per-mode labels
  (Kapı/Peron/İskele) rather than a new `platform` column.
- **New field**: `stays.cost_minor` + `cost_currency` (stay total). `stay_event` items carry no cost so
  day totals don't double-count; the overview shows the stay total.
- Stay → `stay_event` items: two real records (travel-domain); edits to the stay rewrite them in the
  same transaction. "Staying at" strips, night gaps, derived arrival rows and "next" are computed only.
- Notes: `target_type ∈ {trip, day, item, transport, stay}` in Phase 7 (`place` added by Phase 6);
  cascading tombstones when the target is deleted.
- Optional: store the picked city id on transport endpoints (`from_city_id`, `to_city_id`) so the edit
  form shows "Bodrum" rather than the zone's city "İstanbul". Without it, the UI derives the city name
  from the zone. Recommendation: store it (two nullable text columns, cheap).

## Token flags (need approval)

- `kindMeal #E8843A` fails 3:1 for icons on white. Proposal: icon/text uses a darker
  `kindMealStrong #B85F1C` (~4.5:1); the tint backgrounds keep `#E8843A` at 15%.
- No other new colours. Derived arrival row (dashed `kindTransport` border, 6% tint) and the stay
  strip (10% `kindStayEvent`) are opacity variants of existing tokens via `withOpacity`.

## Files written

- `docs/design/screens/bookings-notes.md`
