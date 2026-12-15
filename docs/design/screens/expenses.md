# Screen spec — Expenses and category budgets (Phase 9a)

> Status: **draft for approval** (product-ux, 2026-12-13). Scope:
> [Phase 9a plan, revision 2](../../phases/09a-expenses-plan.md) (approved). ADR to come: 0023.
> User decisions applied: **no currency conversion of any kind**; **budgets per category** (each in
> its own currency); **deleting a linked item/stay also deletes its expenses**; **"Düzenlemelerimle
> geri yükle" re-creates the linked expenses**. Plan defaults assumed for decisions 3 and 5:
> `spent_on` is an optional calendar date, the link (item or stay) can be changed after creation,
> and there are seven fixed categories.
> Visual language, tokens, Turkish copy, tabular numbers, `FormModalShell` / `Sheet` / `Dialog` /
> `Toast` / `Banner` / `NotesSection` patterns are the same as in [day-timeline.md](day-timeline.md),
> [bookings-notes.md](bookings-notes.md) and [reminders.md](reminders.md). Money is always shown by
> the existing `formatMoney` (`1.250,50 €`, `12.500 JPY`: Turkish grouping, the symbol for TRY / EUR / USD / GBP,
> otherwise the ISO code, after the amount). Example data uses the May 2026 sample trip (12–18 May, İstanbul → Budapeşte → Viyana),
> spending in EUR, HUF and TRY.

## Summary

Each trip gets a fourth tab, **Harcamalar**. It shows what the user actually spent, **one total
per currency** (never one combined number, never converted). There are two views: **Günler** (a
list grouped by day, with each day's totals) and **Kategoriler** (spending per category, with that
category's budgets as progress bars). A budget belongs to one category and one currency. It is
compared only with spending in the same category and currency. Spending in the same category in
another currency is shown next to it as `bütçeye dahil değil`, so nothing is hidden and nothing is
converted. Expenses can be linked to a transport leg, a stay or an activity/meal. From those detail
sheets, `Harcama ekle` opens the form with the link set and the planned cost filled in. Deleting a
linked record deletes its expenses, and the dialog names the count and the amounts. It also offers
to keep them by removing the link first. All of this is local data. It works offline, syncs like
everything else, and has no network-only action. The app never categorises, estimates or suggests
spending. Defaults come only from the record the user started from.

## Flows

**F1 Add an expense from the Harcamalar tab (main path).**

1. Tab `Harcamalar` → floating `Harcama ekle` button (bottom right, S2.6).
2. `ExpenseFormModal` (S4) opens. The amount field is focused with the numeric keyboard up. The
   currency is preset (S4 default rule), the date is today in the trip's zone when today is a trip
   day, otherwise empty. There is no category, no link, no title.
3. The user types the amount (`1.250,50`), taps a category chip, and optionally changes the date,
   picks a link, or types a title/note.
4. `Kaydet` → row + outbox in one local transaction. The modal closes, toast `Harcama eklendi`,
   and the row appears in its day group (the list scrolls to it if it is off screen). Totals, day
   totals and budget bars update from the same live query.
5. Branches: invalid amount or no category → inline errors, focus moves to the first invalid field,
   and nothing is saved (S4 validation). Save fails (SQLite error) → toast
   `Harcama kaydedilemedi. Tekrar dene.`, the form stays open with its values. Offline → identical;
   the row shows `Henüz eşitlenmedi` until the push succeeds.

**F2 Add from an item / transport / stay sheet (prefilled, linked).**

1. Detail sheet → `Harcamalar` section (S6) → `Harcama ekle`.
2. The form opens with a context line (`Uçuş TK1035 için`) and:
   - **Link** = that record (shown, changeable).
   - **Amount + currency** = the record's planned cost when it has one, with the muted note
     `Planlanan ücretten dolduruldu. Gerçekte ödediğin tutarı yaz.` Without a planned cost both are
     empty (currency uses the S4 default).
   - **Category** from the link: transport → `Ulaşım`, stay → `Konaklama`, meal → `Yeme & içme`,
     activity / place → `Aktiviteler`, note item → none. This is a fixed table, not a guess, and
     the user can change it.
   - **Date** = the item's day date / the transport's departure day date / the stay's check-in date.
     Untimed ideas (Fikirler) have no date → empty.
3. Save as in F1 step 4. The toast is shown over the sheet, and the sheet's section updates in place.
   The planned cost on the record is **not** changed and is never added to totals.

**F3 Edit / delete an expense.**

1. Tap a row (tab list, category drill-down, or a sheet section) → S4 prefilled
   (`Harcamayı düzenle`). Every field is editable, including the link (decision 5) and the
   currency (the amount + currency pair is saved together).
2. `Kaydet` is enabled only when something changed. Unsaved-changes dialog as in Phase 5.
3. `Harcamayı sil` (danger text at the bottom) → dialog `Harcama silinsin mi?` with the body
   `Yeme & içme · 45,00 € · 14 May Per. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`
   Actions `Sil` (danger) / `Vazgeç` → modal closes, toast `Harcama silindi`. No undo (as for notes
   and reminders).
4. The expense is deleted on another device while the form is open → the form closes, toast
   `Bu harcama başka bir cihazda silindi.` Its linked record is deleted elsewhere (the expense is
   hidden by the live-parent join) → the form closes, toast
   `Bu harcamanın bağlı olduğu kayıt silindi.`

**F4 Set a budget.**

1. Entry points: `Kategoriler` view → `Bütçe ekle` on a category row (category preset), or
   `Bütçeleri düzenle` (S5 list) → `Bütçe ekle`. First-use empty state → `Bütçe belirle`.
2. Budget form (S5.2): category (preset or pick), currency (default rule S4), amount →
   `Kaydet`. The bar appears in the `Kategoriler` view right away.
3. A live budget for that category and currency already exists → inline
   `Yeme & içme için zaten bir EUR bütçesi var (300,00 €).` + text button `Onu düzenle` (opens
   that budget). `Kaydet` is disabled. Nothing is overwritten.
4. Edit: tap a budget → same form, prefilled. Changing only the amount updates it. Changing the
   category or currency replaces the budget (delete + create in one local transaction; no extra
   prompt, the result looks like an edit). If the new key collides, step 3 applies.
5. Delete → dialog `Yeme & içme bütçesi silinsin mi?` · body
   `300,00 € bütçe kaldırılır. Harcamalar silinmez.` · `Sil` / `Vazgeç` → toast `Bütçe silindi`.

**F5 Duplicate budget after sync (two offline devices, plan option C).**

1. Device A and device B each create `Yeme & içme · EUR` offline. Both sync, and the server keeps
   both.
2. On every device, the effective budget is the one with the smallest id (the earliest created).
   The bar uses it.
3. The `Kategoriler` row shows a warning line under that currency's bar:
   `Bu kategori için iki EUR bütçesi var. Birini sil.` + text button `Bütçeleri düzenle`.
4. S5 lists both, tagged `Geçerli` / `Kullanılmıyor`, with the same hint. The user deletes one
   (either). The warning disappears. Nothing is deleted or merged automatically.

**F6 Delete a record that has linked expenses (decision 3, with the unlink-first path).**

1. Delete an item, transport or stay that has ≥ 1 live linked expense (from the sheet or the
   timeline row action).
2. The existing delete dialog gets the expenses sentence and a third action (S7):
   - `Sil` (danger) → the record, its notes, reminders **and** linked expenses are deleted (server
     cascade; the device hides them via the join and queues nothing for the expenses). Toast as
     today (`Silindi`).
   - `Harcamaları koru ve sil` → in one local transaction: every linked expense is unlinked (an
     empty title gets the record's title, so the row keeps its context, e.g. `Uçuş TK1035`), then
     the record is deleted. Toast `Silindi. 2 harcama korundu.`
   - `Vazgeç`.
3. A record with no linked expenses → the dialog is unchanged (no extra sentence, no third action).
4. Offline: identical. The cascade happens on the server on push. The device already hides the
   expenses, so the totals change immediately.

**F7 Delete a trip.** The trip delete sheet body names expenses and budgets when they exist (S7).
`Seyahati koru` after a delete conflict restores expenses and budgets with the trip (plan default).

**F8 Remote delete conflict → "Düzenlemelerimle geri yükle" (decision 6 = B).**

1. Another device deleted an item/stay this device edited. The ADR 0008 conflict sheet shows the
   record conflict.
2. When the record has hidden linked expenses on this device, one more muted line:
   `Bağlı 2 harcama (90,00 €, 1.500,00 ₺) da geri yüklenir.`
3. `Düzenlemelerimle geri yükle` → the record is re-created as today. The linked expenses are
   re-created under the new id and become visible again. `Silmeyi kabul et` → they stay deleted.
   That button's line: `Bağlı 2 harcama da silinmiş kalır.` (shown under the buttons, muted).
4. Notes are **not** restored (unchanged, STATUS Deferred). The copy does not mention them.

**F9 Filter the list.** `Kategoriler` view → tap a category row → `Günler` view filtered to that
category (filter chip under the view switcher). Sheet section → `Tümünü gör (5)` → `Günler` view
filtered to that record. The filter chip `×` clears it. The filter is ephemeral UI state (not
stored), and leaving the tab clears it.

## Screens

### S1 Navigation placement (decided here)

**A fourth trip tab, `Harcamalar`**, placed third: `Genel Bakış` · `Günler` · `Harcamalar` ·
`Yerler`. Icon Lucide `Wallet`. Accessibility label `Harcamalar sekmesi`. Route
`app/(app)/trips/[tripId]/(tabs)/expenses.tsx`, feature code in `src/features/expenses/`.

Why a tab and not a section of `Genel Bakış`: spending is logged several times a day, one-handed,
often at a till. It needs to be one tap from anywhere in the trip, with a fixed add button. A section
at the bottom of an already long overview would be a scroll and a tap away. `Yerler` (Phase 6,
still a placeholder) stays last, so `Harcamalar` keeps its position when Phase 6 lands. Four tabs
still fit at 200% text on a 320 pt screen (labels wrap to two lines, which the tab bar allows).

### S2 Harcamalar tab — layout top → bottom

1. **`PageHeader`**: title = trip name, subtitle `Harcamalar`, back to trips (as the other tabs).
   `SyncIndicator` in the header as elsewhere.
2. **Totals header** (scrolls away). Label `Toplam harcama` (`labelMedium`, `textMuted`, role
   `header`). Below it, one **currency block per currency**, laid out as a wrapping row (2 per row
   on phones, min width 50% minus gutter; never a horizontal scroller, so nothing is hidden):
   - Amount `displayMedium` (Outfit 24/600), tabular figures: `1.482,50 €`.
   - Under it, `bodySmall` muted: `EUR · 9 harcama`.
   - Order: by number of expenses (most first), then by code. The order is stable while the screen is
     open and is presentation only.
   - No "≈", no grand total, no plus signs between blocks. A hairline vertical divider separates the
     two blocks in a row. Blocks are visually equal; no currency is "home".
   - Filtered (F9): label becomes `Toplam · Yeme & içme` / `Toplam · Uçuş TK1035`, and the blocks
     show the filtered sums only.
3. **View switcher** (sticky once the totals header scrolls off): 2-segment control
   `Günler` | `Kategoriler`, full width, 44 pt. It is followed by the **filter chip** when a filter is
   active: `Yeme & içme  ×` (selected `Chip` with a close icon, 44 pt hit area).
4. **Günler view** (S2.4) or **Kategoriler view** (S3).
5. Bottom padding 96 pt, so the last row clears the floating button.
6. **Floating `Harcama ekle` button**: extended pill, 56 pt tall, `Plus` icon + label, `accent`
   background, `accentText` label, `elevation.md`, 16 pt from the right and bottom safe edge (above
   the tab bar). It stays visible while scrolling. It is always on, offline too.

**S2.4 Günler view (list grouped by day)**

- `SectionList`, sticky section headers. Group order follows the plan's list order (`spent_on`
  desc, nulls last): `Yolculuk sonrası` → trip days, newest first → `Yolculuk öncesi` → `Tarihsiz`.
  Only groups with expenses are shown. During the trip, the most recent day is at the top, which is
  what the user is most likely checking.
- **Section header** (min 44 pt, `bg` with a hairline bottom border when stuck):
  left `Gün 3 · 14 May Per` (`titleSmall`) / `Yolculuk öncesi` / `Yolculuk sonrası` / `Tarihsiz`;
  right, the group's per-currency totals in `labelLarge` tabular, joined with `·`
  (`186,00 € · 4.500,00 HUF`). When they don't fit, the totals wrap under the label (right-aligned
  is dropped; nothing is truncated).
- **Expense row** (min 64 pt, full-width pressable, no card, hairline divider, 16 pt gutter):
  - Leading: category icon 20 pt in a 40 pt circle (S3 category table: tinted background at 15%,
    icon in the strong colour).
  - Line 1 (`titleMedium`, 1 line, ellipsis): title, or the category label when there is no title.
  - Line 2 (`bodySmall`, `textMuted`, 1 line): `Yeme & içme · Café Central` (category + link
    title). When the title is empty, line 2 shows only the link, or nothing. In `Yolculuk öncesi` /
    `Yolculuk sonrası` groups, line 2 starts with the date `3 Mar Sal · `.
  - Trailing (`labelLarge`, `text`, tabular, right-aligned, never truncated): `45,00 €`.
  - Status line (`bodySmall`, muted) when applicable: `Henüz eşitlenmedi`, or a conflict line
    `AlertTriangle` + `Çakışma var, çözmek için aç` (`text` colour, warning icon).
  - Tap → S4 edit. Long-press → nothing (actions are in `accessibilityActions`).
- Within a group: `created_at` desc (plan order).

#### S2.5 Planlanan ücretler (added 2026-12-15, user request)

A price typed on a stay, activity, meal or transport leg (`Ücret`) used to be visible only on that
record. The tab now lists them after the day groups (and after the category view) so a hotel price
is not "lost". They are plans, not spending (ADR 0023 is unchanged):

- Header `Planlanan ücretler`, a muted line that they are not part of the totals, and
  `Henüz harcamaya dönmemiş: <per-currency sums>` (rows that already have a linked expense are
  left out of that sum; currencies are never merged).
- Row: category icon, title, section (`Konaklama`, `Gün 3 · …`, `Ulaşım`, `Fikirler`), amount.
  The action `Harcama olarak ekle` opens S4 with the link set and the amount prefilled (the existing
  `Planlanan ücretten dolduruldu…` note). Once an expense is linked the action becomes the label
  `Harcama eklendi`.
- Hidden while a filter chip is active. Nothing is stored twice: the rows are read from the same
  item and stay records as the link picker.

### S3 Kategoriler view (category breakdown + per-category budgets)

Top → bottom:

1. **Toplam bütçe line** (only for a currency that has budgets in **two or more** categories; with
   one budget it would repeat that row): `Toplam bütçe · EUR` + `540,00 € / 900,00 €` and muted
   `Bütçeli kategorilerdeki EUR harcaması`. It is a derived sum per currency, never stored, never
   across currencies. One line per qualifying currency.
2. **`Bütçeleri düzenle`** text button (44 pt, right-aligned) → S5. Hidden when there are no
   budgets (the per-row `Bütçe ekle` covers the first one).
3. **Category rows**, in the fixed category order. A category is listed when it has spending or a
   budget. Categories with neither are omitted. When some are omitted, a muted footer reads
   `Harcaması ve bütçesi olmayan kategoriler gösterilmiyor.`

**Category table** (labels, icons, colours: existing tokens only, no new colour; never colour alone)

| `category`      | Label (TR)           | Lucide icon       | Colour (icon / 15% tint)      |
| --------------- | -------------------- | ----------------- | ----------------------------- |
| `accommodation` | `Konaklama`          | `BedDouble`       | `kindStay`                    |
| `transport`     | `Ulaşım`             | `Plane`           | `kindTransport`               |
| `food`          | `Yeme & içme`        | `UtensilsCrossed` | `kindMealStrong` / `kindMeal` |
| `activities`    | `Aktiviteler`        | `Ticket`          | `kindActivity`                |
| `shopping`      | `Alışveriş`          | `ShoppingBag`     | `textMuted` (neutral)         |
| `fees`          | `Harçlar & ücretler` | `Receipt`         | `textMuted` (neutral)         |
| `other`         | `Diğer`              | `Shapes`          | `textMuted` (neutral)         |

The picker shows a helper caption under `Harçlar & ücretler`: `vize, SIM kart, banka, bahşiş`.

**Category row anatomy** (one block per category, 16 pt padding, hairline between blocks):

- Header line: icon circle (32 pt) + label (`titleMedium`) + right `Harcamaları gör` chevron
  (the whole header line is the touch target, 44 pt, → F9 filter). Without spending, the chevron is
  hidden.
- **One line per budget currency** (effective budgets only, by currency code):
  - Text line (`bodyMedium`, tabular): `210,00 € / 300,00 €`, then a muted status on the right:
    `Kalan 90,00 €`, `Bütçe doldu` (exactly 100%), or `AlertTriangle` + `30,00 € aşıldı`
    (`text` colour, icon in `danger`).
  - **Bar**: 8 pt tall, radius `full`, track `border`, fill `accent` up to 100%. Over budget: the
    fill is full and turns `danger`, **plus** the icon and `aşıldı` text above (never colour alone).
    0 spent → empty track, text `0,00 € / 300,00 €` · `Kalan 300,00 €`.
- **Spending in currencies without a budget in this category**, when the category has at least one
  budget: one muted line `Bütçeye dahil değil · 12.500 JPY · 1.500,00 ₺` (info icon `Info` 16 pt).
  It is not part of any bar.
- **Category without a budget**: the per-currency spent amounts as one line
  (`85,00 € · 6.000,00 HUF`, `bodyMedium` tabular), with a text button `Bütçe ekle` (44 pt) →
  S5.2 with this category preset.
- **Duplicate warning** (F5) under the affected currency's bar: `AlertTriangle` (warning colour) +
  `Bu kategori için iki EUR bütçesi var. Birini sil.` (`bodySmall`, `text`) + `Bütçeleri düzenle`.

**Example (Yeme & içme with a EUR budget, spending in EUR and TRY):**

```
(icon) Yeme & içme                             Harcamaları gör >
       210,00 € / 300,00 €                       Kalan 90,00 €
       ====================---------
       (i) Bütçeye dahil değil · 1.500,00 ₺
```

### S4 Expense form (`ExpenseFormModal`, full-screen, `FormModalShell`)

Header `Vazgeç` · `Yeni harcama` / `Harcamayı düzenle` · `Kaydet`. Context line (muted), only when
opened from a sheet: `Uçuş TK1035 için` / `Hotel Astoria için` / `Café Central için`.

Top → bottom:

1. **Tutar** (`CostFields`, label `Tutar`, required): amount field + currency chips + ISO field, plus
   the money hint, readout and errors of S8. Autofocus on new expenses (not on edit).
   - **Currency chips**: the currencies already used in this trip's expenses and budgets (most
     used first), then `TRY`, `EUR`, `USD`, `GBP` when not already shown. At most 6 chips; anything
     else goes in the ISO field.
   - **Default currency** (new expense, in this order): the linked record's planned-cost currency →
     the currency of this trip's most recently created expense → the existing items' rule (last item
     cost currency) → `TRY`. This is "last used", not a suggestion.
2. **Kategori** (required): 7 chips with icon + label (S3 table), wrapping, radiogroup. No
   default unless set from the link (F2). Tapping the selected chip keeps it (it is required).
3. **Tarih**: a field-like row showing `14 May Per · Gün 3` / `3 Mar 2026 Sal` (outside the trip:
   the year is shown) / `Tarih yok` (muted). Tap → date sheet (S4.1).
4. **Bağlantı**: a field-like row showing `Bağlantı yok` (muted) or the kind icon + `Uçuş TK1035 ·
14 May`. Tap → link sheet (S4.2). A trailing `×` (44 pt, label `Bağlantıyı kaldır`) when set.
5. **Başlık** (optional, max 200): placeholder = the selected category label (`Örn. Yeme & içme`
   until a category is picked, then `Yeme & içme`). Hint: `Boş bırakırsan kategori adı görünür.`
6. **Not** (optional, multiline, 3 lines visible, max 2.000; counter appears after 1.800).
7. Edit mode only: status line (`Henüz eşitlenmedi` / ADR 0008 conflict banner at the top of the
   form, as in other forms), then `Harcamayı sil` (danger text button, 44 pt).

**Link-driven defaults while editing the form:** picking a link sets the category and the date only
if the user has not set them in this form session, and fills the amount only if the amount field is
empty and the record has a planned cost (with the `Planlanan ücretten dolduruldu…` note). Removing
the link changes nothing else.

**Validation** (on blur and on `Kaydet`; `Kaydet` stays enabled on a new form so that tapping it
reveals the errors):

| Field    | Rule                | Message                                  |
| -------- | ------------------- | ---------------------------------------- |
| Tutar    | empty               | `Tutar gir.`                             |
| Tutar    | parser errors       | S8 table                                 |
| Tutar    | = 0                 | `Tutar 0'dan büyük olmalı.`              |
| Tutar    | > 10^13 minor units | `Bu tutar çok büyük.`                    |
| Currency | not `^[A-Z]{3}$`    | `Para birimi seç` (existing)             |
| Kategori | none                | `Kategori seç.`                          |
| Tarih    | typed date invalid  | `Geçerli bir tarih gir (GG.AA.YYYY).`    |
| Başlık   | > 200               | `Başlık en fazla 200 karakter olabilir.` |
| Not      | > 2.000             | `Not en fazla 2.000 karakter olabilir.`  |

Errors sit under their field (`danger`, role `alert`, live region). On a failed `Kaydet`, focus and
scroll move to the first invalid field.

**S4.1 Date sheet** (`Sheet`, content height up to 80%; title `Harcama tarihi`)

- `Tarih yok` row (radio).
- Trip days: `Gün 1 · 12 May Sal` … (radio rows, 56 pt). Today, when it is a trip day, has the
  `Bugün` pill. On trips longer than 14 days, the list scrolls inside the sheet with today (or the
  selected day) scrolled into view.
- `Başka bir tarih` → an inline masked text field `GG.AA.YYYY` (numeric keyboard) + `Tamam`. This is
  for spending before or after the trip (deposits, visa fees). No native date-picker dependency.
- Selecting a row closes the sheet.

**S4.2 Link sheet** (`Sheet`, full height; title `Neye bağlı?`)

- Search field `Ara` (local, diacritic-insensitive, on titles and route/stay names).
- `Bağlantı yok` row (radio) first.
- Sections, in this order, each omitted when empty:
  `Ulaşım` (legs by departure: mode icon, `IST → BUD`, `14 May 22:30`) ·
  `Konaklama` (stays by check-in: `Hotel Astoria`, `12–16 May`) ·
  one section per trip day `Gün 3 · 14 May Per` (activity, meal and place items in the user's
  order: kind icon, title, time if any) · `Fikirler` (unscheduled items).
- Excluded: note items, `stay_event` rows (the stay itself is the target), derived rows.
- Selected row: trailing `Check`. Tap → selects and closes.
- Empty search: `"müze" ile eşleşen kayıt yok.` Trip with no linkable records: `Bu seyahatte
bağlanabilecek ulaşım, konaklama ya da etkinlik yok.`

### S5 Budgets (`BudgetsModal`, full-screen, `FormModalShell` chrome without `Kaydet`)

**S5.1 Budget list.** Header `Kapat` · `Bütçeler`. Intro (muted, once at the top):
`Her bütçe bir kategori ve bir para birimi içindir. Sadece aynı para birimindeki harcamalarla
karşılaştırılır; çeviri yapılmaz.`

- Rows grouped by category (fixed order), then by currency code. Row (56 pt): category icon +
  label, right `300,00 €` (tabular), chevron. Tap → S5.2 edit.
- Duplicate rows (F5): both shown. The effective one has an outlined pill `Geçerli`, the other
  `Kullanılmıyor` (same pill style as `Önerilen` in reminders.md: `labelSmall`, `text` colour,
  1 pt `border`). Under the pair: `Bu kategori için iki EUR bütçesi var. Birini sil.` Swipe is not
  used; deleting is in S5.2 or the row's accessibility action.
- `Henüz eşitlenmedi` per row when pending.
- `Bütçe ekle` button (secondary, full width) at the end of the list.
- Empty: `Henüz bütçe yok. Bir kategori için harcama sınırı koyabilirsin.` + `Bütçe ekle`.

**S5.2 Budget form** (`Sheet`, content height; title `Yeni bütçe` / `Bütçeyi düzenle`)

1. `Kategori` chips (as S4.2, required). Preset when opened from a category row.
2. `Tutar` via `CostFields` (label `Bütçe tutarı`, same hint/readout/errors as S8; currency default
   as in S4).
3. Duplicate check (live, on category or currency change): `Yeme & içme için zaten bir EUR bütçesi
var (300,00 €).` + `Onu düzenle`. `Kaydet` is disabled. In edit mode, the budget's own key does
   not count.
4. Buttons: `Kaydet` (primary) · edit mode: `Bütçeyi sil` (danger text) · `Vazgeç`.
5. Edit + category/currency change → replace (delete + create, one transaction). Muted note under
   the chips once the key is changed: `Kategori ya da para birimi değişince bütçe yeniden oluşturulur.`
   This explains why the change is a new record after sync, without any extra step.

### S6 Detail sheets — `Harcamalar` section

| Sheet                  | Position                               | Link target    |
| ---------------------- | -------------------------------------- | -------------- |
| `ItemDetailSheet`      | after `Hatırlatmalar`, before `Notlar` | the item       |
| `TransportDetailSheet` | after `Hatırlatmalar`, before `Notlar` | the item (leg) |
| `StayDetailSheet`      | after `Hatırlatmalar`, before `Notlar` | the stay       |

Not shown for note items (`kind = note`). The derived arrival row opens the transport sheet, so it
shows the same section.

`ExpensesSection` (built like `NotesSection`):

1. **Header**: `Harcamalar` (`titleMedium`, role `header`) + count `(2)` + text button
   `Harcama ekle` with `Plus` (44 pt, accent) → F2.
2. **Summary line** (when ≥ 1): `Harcanan: 90,00 € · 1.500,00 ₺` (`bodyMedium`, tabular). The
   planned cost stays where it already is in the sheet (`≈ 120,00 €`) and is not compared here
   (planned vs actual is out of scope).
3. **Rows**: up to 3 compact expense rows (S2.4 anatomy without the link part of line 2, which is
   this record), newest first. Tap → S4 edit.
4. More than 3 → `Tümünü gör (5)` text button → `Harcamalar` tab filtered to this record (F9). The
   sheet closes.
5. **Empty**: one muted line `Bu kayıt için harcama yok.` (the header button is the action).
6. Loading: header + 1 skeleton line. Error: `Harcamalar yüklenemedi.` + `Tekrar dene` (the rest of
   the sheet stays usable).

### S7 Delete dialogs (new wording)

Amount list rule: per currency, in the S2 order, formatted with `formatMoney`, joined with `, `.
Four or more currencies → the first two + `ve 2 para birimi daha`. Counts use the number, never a
word (`1 harcama`, `2 harcama`).

| Dialog                        | Title                              | Body                                                                                                                                                | Actions                                                    |
| ----------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Item, no notes                | `Silinsin mi?` (existing)          | `"Café Central" bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır. Bağlı 1 harcama (45,00 €) da silinir.`                                     | `Sil` (danger) · `Harcamaları koru ve sil` · `Vazgeç`      |
| Item / transport, with notes  | `Bu ulaşım silinsin mi?`           | `"…" bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır. Notları ve bağlı 2 harcama (90,00 €, 1.500,00 ₺) da silinir.`                         | same                                                       |
| Stay                          | `Hotel Astoria silinsin mi?`       | `Giriş ve çıkış kayıtları, 2 not ve bağlı 1 harcama (480,00 €) da silinir. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`                | same                                                       |
| Any of the above, no expenses | unchanged                          | unchanged (no expenses sentence)                                                                                                                    | unchanged (`Sil` · `Vazgeç`)                               |
| Trip                          | `Seyahat silinsin mi?`             | `"Orta Avrupa" ve içindeki tüm günler, destinasyonlar, ulaşım, konaklama, notlar, 12 harcama ve 3 bütçe silinecek.` (each money part only when > 0) | `Evet, sil` · `Vazgeç` (existing; no keep path for a trip) |
| Expense                       | `Harcama silinsin mi?`             | `Yeme & içme · 45,00 € · 14 May Per. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.`                                                      | `Sil` (danger) · `Vazgeç`                                  |
| Budget                        | `Yeme & içme bütçesi silinsin mi?` | `300,00 € bütçe kaldırılır. Harcamalar silinmez.`                                                                                                   | `Sil` (danger) · `Vazgeç`                                  |

With the third action, a second muted sentence explains it: `"Harcamaları koru" dersen bağlantıları
kaldırılır, harcamalar listede kalır.` The `Dialog` component already takes several actions, so no
component change is needed. Button order: the destructive default first (it is what the user came
to do), the keep path second, cancel last.

### S8 Money input: hint, readout and errors (every money field)

Applies to `CostFields` everywhere: expense, budget, item cost (`Ücret` / `Tahmini ücret`),
transport cost, stay total.

- **Placeholder by currency digits `d`**: `d = 0` → `Örn. 12.500`; `d = 2` → `Örn. 1.250,50`;
  `d = 3` → `Örn. 1.250,500`; `d = 4` → `Örn. 1.250,5000`. It replaces the fixed `Örn. 45,00`.
- **Hint** (`bodySmall`, muted, under the field, always visible):
  - `d = 2`: `Binlik için nokta, kuruş için virgül: 1.250,50`
  - `d = 0`: `JPY kuruşsuz girilir: 12.500` (code of the selected currency)
  - `d = 3`: `KWD 3 ondalık hanelidir. 1.250 = 1,250 KWD. 1250 KWD için 1250 yaz.`
  - `d = 4`: `CLF 4 ondalık hanelidir: 1.250,5000`
- **Readout** (live, `bodySmall`, `text`, live region polite): when the input is valid **and**
  contains a separator, show how it was read: `= 1.250,50 €` / `= 12.500 JPY` / `= 1,250 KWD`. This
  removes the ambiguity of `1.250` (EUR: one thousand two hundred fifty; KWD: one point two five)
  without a dialog. Hidden while invalid (the error takes its place).
- **Errors** (on blur and on save; `danger`, role `alert`). The field keeps the typed text:

| Parser outcome                                 | Message                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| characters other than digits, `.`, `,`, spaces | `Sadece rakam, nokta ve virgül yaz.`                                     |
| leading / trailing separator, empty group      | `Tutar bir rakamla başlayıp bitmeli.`                                    |
| malformed grouping (`12.50.0`)                 | `Binlik ayraçları 3 hanede bir koy (örn. 1.250.000).`                    |
| too many decimals, `d = 0`                     | `JPY kuruşsuz girilir. Virgülden sonrasını sil.`                         |
| too many decimals, `d ≥ 1`                     | `EUR için en fazla 2 ondalık hane yazılabilir.` (code and `d` filled in) |
| above the cap / `MAX_SAFE_INTEGER`             | `Bu tutar çok büyük.`                                                    |

- Changing the currency re-validates the typed text with the new `d` (e.g. `12,5` valid for EUR
  becomes `JPY kuruşsuz girilir…` for JPY). The text is never rewritten.
- Keyboard: `decimal-pad`. On iOS with a Turkish region the pad shows only `,`. That is fine:
  `1250,50`, `12500` and `12,500` (JPY → 12500) all parse, and the readout confirms the value.

### S9 Conflict labels and values

Field labels (conflict sheet, `conflict-labels.ts`):

| Entity            | Field(s)                  | Label          | Value format                                                          |
| ----------------- | ------------------------- | -------------- | --------------------------------------------------------------------- |
| `expenses`        | `amount_minor`+`currency` | `Tutar`        | `formatMoney` as one value (`45,00 €`); the pair is resolved together |
| `expenses`        | `category`                | `Kategori`     | Turkish label (`Yeme & içme`)                                         |
| `expenses`        | `spent_on`                | `Tarih`        | `14 May 2026 Per` · `Tarih yok`                                       |
| `expenses`        | `title`                   | `Başlık`       | text · `Başlık yok`                                                   |
| `expenses`        | `note`                    | `Not`          | first 3 lines · `Not yok`                                             |
| `expenses`        | `item_id`+`stay_id`       | `Bağlantı`     | target title (`Uçuş TK1035`) · `Bağlantı yok` · `Silinmiş bir kayıt`  |
| `expense_budgets` | `amount_minor`            | `Bütçe tutarı` | `formatMoney` with the budget's currency                              |

If the conflict list shows paired fields as two rows, `currency` uses `Para birimi` (value = ISO
code). Record titles in the conflict list: an expense → its title, else
`Yeme & içme harcaması · 45,00 €`; a budget → `Yeme & içme bütçesi (EUR)`.

F8 lines on the remote-delete record conflict (items and stays only, when hidden linked expenses
exist): `Bağlı 2 harcama (90,00 €, 1.500,00 ₺) da geri yüklenir.` (under the restore explanation) ·
`Silmeyi kabul edersen bağlı 2 harcama da silinmiş kalır.`

## States

| Surface                    | Loading (first SQLite read only)                                | Empty                                                                                                                                                                                                                                                                           | Error                                                                                                |
| -------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Harcamalar tab             | skeleton: 2 currency blocks, switcher, 1 section header, 3 rows | **First use** (no expenses, no budgets): `EmptyState`, `Wallet` icon, title `Henüz harcama yok`, body `Ödediklerini buraya ekle. Her para birimi ayrı toplanır, çevrilmez.`, primary `Harcama ekle`, secondary `Bütçe belirle` (the floating button is hidden while this shows) | `ErrorState`: `Harcamalar cihazdan okunamadı.` + `Tekrar dene`                                       |
| Budgets but no expenses    | —                                                               | Totals header hidden. `Günler`: muted `Henüz harcama yok.` `Kategoriler`: budget rows at `0,00 € / 300,00 €`                                                                                                                                                                    | —                                                                                                    |
| Filtered (F9)              | —                                                               | `Bu kategoride harcama yok.` / `Bu kayda bağlı harcama kalmadı.` + `Filtreyi kaldır`                                                                                                                                                                                            | —                                                                                                    |
| Kategoriler view           | inherits the tab skeleton                                       | only budgets or only spending: rows as S3. Neither → the first-use state                                                                                                                                                                                                        | `Bu bölüm yüklenemedi.` + `Tekrar dene`                                                              |
| Expense form / budget form | prefill is synchronous                                          | n/a                                                                                                                                                                                                                                                                             | save: toast `Harcama kaydedilemedi. Tekrar dene.` / `Bütçe kaydedilemedi. Tekrar dene.` (form stays) |
| Link sheet / date sheet    | 3 skeleton rows                                                 | S4.1 / S4.2 copy                                                                                                                                                                                                                                                                | `Kayıtlar yüklenemedi.` + `Tekrar dene`                                                              |
| Sheet section (S6)         | header + 1 skeleton line                                        | `Bu kayıt için harcama yok.`                                                                                                                                                                                                                                                    | `Harcamalar yüklenemedi.` + `Tekrar dene`                                                            |

- **Offline**: every surface works fully. There is no network-only action and no offline banner
  here (the global `SyncIndicator` is enough).
- **Syncing / pending**: per-row `Henüz eşitlenmedi` (expenses and budgets), global indicator.
  Pull-to-refresh on the tab runs a manual sync, as on the other lists.
- **Conflict**: row line `Çakışma var, çözmek için aç`; ADR 0008 banner at the top of S4 / S5.2;
  labels as S9.
- **Duplicate budget**: F5 / S3 / S5.1.
- **Remote delete while open**: F3 step 4; budget: `Bu bütçe başka bir cihazda silindi.`
- **Permission denied**: none (no permission is needed).
- **Long trips / many expenses**: `SectionList` virtualisation. Totals come from one query + pure
  functions (plan). No pagination UI.

## Interactions

| Gesture / event                         | Result                                                                                       | Motion                                    | Reduce motion |
| --------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------- |
| Tap `Harcama ekle` (floating / sheet)   | S4 opens, amount focused                                                                     | modal slide (existing `FormModalShell`)   | system        |
| Save expense / budget                   | Modal closes; toast; list, totals and bars update                                            | new row fades in 150 ms                   | instant       |
| Switch `Günler` / `Kategoriler`         | View swaps; scroll position of each view is kept                                             | cross-fade 150 ms                         | instant       |
| Budget amount or spending changes       | Bar width animates to the new value                                                          | 250 ms `easing.standard`                  | instant       |
| Tap a category header                   | Switches to `Günler` filtered (F9); list scrolls to top                                      | cross-fade 150 ms                         | instant       |
| Tap filter chip `×`                     | Filter cleared; totals header returns to all                                                 | none                                      | —             |
| Scroll the tab                          | Totals header scrolls away; switcher + filter chip stick under the header; day headers stick | none                                      | —             |
| Pick a link in S4.2                     | Sheet closes; category / date / amount filled only when untouched (S4)                       | filled fields flash `surface` tint 150 ms | none          |
| Change currency in `CostFields`         | Placeholder, hint, readout and validation update                                             | none                                      | —             |
| Pull to refresh (tab)                   | Manual sync                                                                                  | platform refresh control                  | platform      |
| Delete dialog `Harcamaları koru ve sil` | Unlink + delete in one transaction; toast `Silindi. 2 harcama korundu.`                      | existing                                  | existing      |

Haptics: `impactLight` on a successful expense save only (it confirms a money entry made at a till
without looking). None on budget save, delete or filters.
Keyboard: in S4 the amount field uses `decimal-pad`. `keyboardShouldPersistTaps="handled"` so the
currency and category chips work with the keyboard up. `Return` on the title field moves to the
note. The form scrolls the focused field above the keyboard (existing `FormModalShell` behaviour).
The floating button hides while the keyboard is up on the tab (there is no text field on the tab,
so this only matters on web).

## Accessibility

- **Money is spoken, not read symbol by symbol.** Every amount gets an accessibility label from a
  `spokenMoney(minor, currency)` helper: no grouping dots, decimal comma, currency **name**:
  `"1250,50 avro"`, `"12500 Japon yeni"`, `"1500 Türk lirası"`, `"4500 Macar forinti"`. Codes without
  a name in the map are spelled out: `"1,250 K W D"`. (`1.250` would otherwise be read as
  "bir nokta iki yüz elli" by some voices.)
- **Totals header**: each currency block is one element: `"Euro toplamı 1482,50 avro, 9 harcama"`.
  The label `Toplam harcama` is a header. Dynamic type 200%: blocks go to one per row; amounts wrap,
  never truncate, never auto-shrink.
- **Expense row**: one element, role `button`, label
  `"Yeme ve içme, Café Central, 45 avro, 14 Mayıs Perşembe. Henüz eşitlenmedi."`; hint
  `"Harcamayı düzenler"`; `accessibilityActions`: `Düzenle`, `Sil` (opens the same dialog).
- **Section headers**: role `header`, label `"Gün 3, 14 Mayıs Perşembe, toplam 186 avro ve 4500
Macar forinti"`.
- **Budget bar**: role `progressbar`, `accessibilityValue` `{ min: 0, max: budget, now: spent,
text }`, text `"300 avro bütçenin 210 avrosu harcandı, 90 avro kaldı"` /
  `"300 avro bütçe 30 avro aşıldı"`. The text line above is not read twice (it is
  `importantForAccessibility="no"` / hidden from a11y, since the bar carries it).
- **`Bütçeye dahil değil` line**: read as `"Bu bütçeye dahil olmayan harcama: 12500 Japon yeni"`.
- **Duplicate warning** and over-budget: text + icon; the warning is read as part of the category
  block.
- **View switcher**: `tablist` / `tab` with `selected`. **Filter chip**: label
  `"Filtre: Yeme ve içme. Kaldırmak için dokun"`, role `button`.
- **Category chips**: `radiogroup` labelled `"Kategori"`, each `radio` with `selected`; `&` is read
  as `"ve"` (label `Yeme ve içme`, not the visual `&`).
- **Date and link rows** in S4: role `button`, label `"Tarih, 14 Mayıs Perşembe, Gün 3"`,
  `"Bağlantı, Uçuş TK1035"` / `"Bağlantı yok"`; hint `"Seçmek için açar"`. The `×` is its own
  button `"Bağlantıyı kaldır"`.
- **Money field**: hint, readout and error are linked to the field (`accessibilityHint` = hint
  text; readout and errors live regions). The readout uses the spoken form: `"Okunan tutar 1250,50
avro"`.
- **Floating button**: role `button`, label `"Harcama ekle"`, 56 pt. It is last in the focus order
  of the tab, after the list. iOS rotor and TalkBack reach it from the end; it is also reachable as
  the first-use primary action.
- **Sheet section**: summary line read `"Harcanan: 90 avro ve 1500 Türk lirası, 2 harcama"`.
- **Dialogs**: the body is read in full; the three actions are separate buttons with their full
  labels.
- **Targets** ≥ 44 pt everywhere (chips via `hitSlop`, `×`, text buttons); rows 64 pt.
- **Dynamic type 200%**: row trailing amount moves under line 1 above 1.3× (so the title is not
  squeezed); category row status text (`Kalan …`) goes under the amounts; segmented labels wrap.
- **Contrast**: category icons use the strong token where the base fails 3:1 (`kindMealStrong`, see
  bookings-notes token flag); neutral categories use `textMuted` (4.7:1 / 5.6:1). The over-budget
  state is icon + `aşıldı` text, not only the red fill. The `accent` bar fill on the `border` track
  is decorative; the values are in text.

## Copy (Turkish)

| Key                   | Text                                                                                                                                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tab                   | `Harcamalar` · a11y `Harcamalar sekmesi`                                                                                                                                                                                                                                                                                                                            |
| header / switcher     | `Toplam harcama` · `Toplam · Yeme & içme` · `Günler` · `Kategoriler` · `9 harcama`                                                                                                                                                                                                                                                                                  |
| groups                | `Yolculuk öncesi` · `Yolculuk sonrası` · `Tarihsiz` · `Gün 3 · 14 May Per`                                                                                                                                                                                                                                                                                          |
| categories            | `Konaklama` · `Ulaşım` · `Yeme & içme` · `Aktiviteler` · `Alışveriş` · `Harçlar & ücretler` (`vize, SIM kart, banka, bahşiş`) · `Diğer`                                                                                                                                                                                                                             |
| actions               | `Harcama ekle` · `Bütçe ekle` · `Bütçe belirle` · `Bütçeleri düzenle` · `Harcamaları gör` · `Tümünü gör (5)` · `Filtreyi kaldır` · `Onu düzenle`                                                                                                                                                                                                                    |
| budget progress       | `210,00 € / 300,00 €` · `Kalan 90,00 €` · `Bütçe doldu` · `30,00 € aşıldı` · `Bütçeye dahil değil · 12.500 JPY`                                                                                                                                                                                                                                                     |
| total budget          | `Toplam bütçe · EUR` · `Bütçeli kategorilerdeki EUR harcaması`                                                                                                                                                                                                                                                                                                      |
| duplicate             | `Bu kategori için iki EUR bütçesi var. Birini sil.` · pills `Geçerli` / `Kullanılmıyor`                                                                                                                                                                                                                                                                             |
| budgets screen        | `Bütçeler` · `Her bütçe bir kategori ve bir para birimi içindir. Sadece aynı para birimindeki harcamalarla karşılaştırılır; çeviri yapılmaz.`                                                                                                                                                                                                                       |
| budget form           | `Yeni bütçe` · `Bütçeyi düzenle` · `Bütçe tutarı` · `Yeme & içme için zaten bir EUR bütçesi var (300,00 €).` · `Kategori ya da para birimi değişince bütçe yeniden oluşturulur.`                                                                                                                                                                                    |
| expense form          | `Yeni harcama` · `Harcamayı düzenle` · `Tutar` · `Kategori` · `Tarih` · `Bağlantı` · `Başlık` · `Not` · `Uçuş TK1035 için` · `Boş bırakırsan kategori adı görünür.` · `Planlanan ücretten dolduruldu. Gerçekte ödediğin tutarı yaz.`                                                                                                                                |
| date / link sheets    | `Harcama tarihi` · `Tarih yok` · `Başka bir tarih` · `GG.AA.YYYY` · `Neye bağlı?` · `Bağlantı yok` · `Bağlantıyı kaldır` · `Ara`                                                                                                                                                                                                                                    |
| sheet section         | `Harcamalar` · `Harcanan: 90,00 € · 1.500,00 ₺` · `Bu kayıt için harcama yok.`                                                                                                                                                                                                                                                                                      |
| empty                 | `Henüz harcama yok` · `Ödediklerini buraya ekle. Her para birimi ayrı toplanır, çevrilmez.` · `Henüz bütçe yok. Bir kategori için harcama sınırı koyabilirsin.` · `Bu kategoride harcama yok.` · `Bu kayda bağlı harcama kalmadı.` · `Harcaması ve bütçesi olmayan kategoriler gösterilmiyor.`                                                                      |
| link sheet empty      | `"müze" ile eşleşen kayıt yok.` · `Bu seyahatte bağlanabilecek ulaşım, konaklama ya da etkinlik yok.`                                                                                                                                                                                                                                                               |
| validation            | `Tutar gir.` · `Tutar 0'dan büyük olmalı.` · `Bu tutar çok büyük.` · `Kategori seç.` · `Geçerli bir tarih gir (GG.AA.YYYY).` · `Başlık en fazla 200 karakter olabilir.` · `Not en fazla 2.000 karakter olabilir.`                                                                                                                                                   |
| money hints           | `Binlik için nokta, kuruş için virgül: 1.250,50` · `JPY kuruşsuz girilir: 12.500` · `KWD 3 ondalık hanelidir. 1.250 = 1,250 KWD. 1250 KWD için 1250 yaz.` · `= 1.250,50 €`                                                                                                                                                                                          |
| money errors          | `Sadece rakam, nokta ve virgül yaz.` · `Tutar bir rakamla başlayıp bitmeli.` · `Binlik ayraçları 3 hanede bir koy (örn. 1.250.000).` · `JPY kuruşsuz girilir. Virgülden sonrasını sil.` · `EUR için en fazla 2 ondalık hane yazılabilir.`                                                                                                                           |
| delete (expense side) | `Harcama silinsin mi?` · `Yeme & içme bütçesi silinsin mi?` · `300,00 € bütçe kaldırılır. Harcamalar silinmez.`                                                                                                                                                                                                                                                     |
| delete (linked)       | `Bağlı 1 harcama (45,00 €) da silinir.` · `Notları ve bağlı 2 harcama (90,00 €, 1.500,00 ₺) da silinir.` · `"Harcamaları koru" dersen bağlantıları kaldırılır, harcamalar listede kalır.` · `Harcamaları koru ve sil` · `ve 2 para birimi daha`                                                                                                                     |
| delete (trip)         | `… ulaşım, konaklama, notlar, 12 harcama ve 3 bütçe silinecek.`                                                                                                                                                                                                                                                                                                     |
| conflict              | `Tutar` · `Para birimi` · `Kategori` · `Tarih` · `Başlık` · `Not` · `Bağlantı` · `Bütçe tutarı` · `Bağlantı yok` · `Silinmiş bir kayıt` · `Bağlı 2 harcama (…) da geri yüklenir.` · `Silmeyi kabul edersen bağlı 2 harcama da silinmiş kalır.`                                                                                                                      |
| toasts                | `Harcama eklendi` · `Harcama kaydedildi` · `Harcama silindi` · `Bütçe eklendi` · `Bütçe kaydedildi` · `Bütçe silindi` · `Silindi. 2 harcama korundu.` · `Harcama kaydedilemedi. Tekrar dene.` · `Bütçe kaydedilemedi. Tekrar dene.` · `Bu harcama başka bir cihazda silindi.` · `Bu harcamanın bağlı olduğu kayıt silindi.` · `Bu bütçe başka bir cihazda silindi.` |
| errors                | `Harcamalar cihazdan okunamadı.` · `Harcamalar yüklenemedi.` · `Bu bölüm yüklenemedi.` · `Kayıtlar yüklenemedi.` · `Tekrar dene`                                                                                                                                                                                                                                    |
| row status            | `Henüz eşitlenmedi` · `Çakışma var, çözmek için aç`                                                                                                                                                                                                                                                                                                                 |

## Open questions (for the user)

1. **Overview summary.** Should `Genel Bakış` also show one line `Harcamalar: 1.482,50 € ·
4.500,00 HUF ›` (tap → tab)? Recommendation: **not in 9a**. The tab is one tap away and the
   overview is already long. Note it in Deferred.
2. **Category on a new unlinked expense.** Required with no default (recommended: one extra tap,
   but every total stays meaningful), or default `Diğer` (faster entry, but `Diğer` would fill up)?
3. **`Harcamaları koru ve sil`** copies the record's title into kept expenses that have no title, so
   `Uçuş TK1035` stays readable after the link is gone. OK? (Recommended; it mirrors "unlink and
   copy the location text" for places.)
4. **Name of the `fees` category**: `Harçlar & ücretler` (recommended) or a shorter `Ücretler`
   (which is easy to confuse with the existing `Ücret` cost field)?

## Flags for architect / mobile-engineer

- **Parser must return a reason, not only `null`.** S8 needs distinct messages, so the shared parser
  should expose a discriminated result, e.g. `parseMoneyInput(text, currency): { ok: true; minor }
| { ok: false; reason: 'chars' | 'edge' | 'grouping' | 'decimals' | 'range' | 'empty' }`.
  `toMinorUnits` can stay a thin wrapper returning `number | null` (the plan keeps its signature).
  `parseCost` / `COST_MESSAGES` map reasons to the S8 copy.
- **`CostFields` changes** (shared by all money fields): currency-dependent placeholder + hint,
  the live readout, optional `currencyOptions` (S4 chip rule), an optional `note` line (planned-cost
  prefill). Component-level only, no dependency.
- **`spokenMoney(minor, currency)`** + a small static Turkish currency-name map (TRY, EUR, USD,
  GBP, JPY, CHF, HUF, CZK, PLN, KWD… as needed; unknown → spelled code). Pure, unit-tested,
  no `Intl` dependency on Hermes.
- **`Harcamaları koru ve sil`** = for each linked live expense, an update `{ item_id: null, stay_id:
null, title: title ?? recordTitle }`, then the record delete, in **one** local transaction and in
  outbox order (updates before the delete). The server sees plain updates followed by the delete,
  so the cascade finds nothing to tombstone. No protocol change.
- **Delete dialogs** need the linked live expense count + per-currency sums (a `useExpensesForTarget`
  summary, like `use-note-count`). The trip dialog needs expense and budget counts.
- **Restore (decision 6 = B)**: the conflict sheet needs the hidden linked expenses' count + sums
  for the item/stay being restored (read through the hidden rows, not the visible join).
- **Floating action button**: no FAB exists in `src/ui`. Build it inside the feature
  (`PressableScale` + `Button` styles, absolute position). Promote it to `src/ui` only on a second
  use.
- **Date entry** outside the trip uses a masked text field, not a native date picker (no new
  dependency). Display dates outside the trip with the year.
- **Effective budget / duplicate** come from the shared `effectiveBudgets`; the UI must show both
  duplicate rows (S5.1), never hide the extra one.
- **No new tokens.** Category colours reuse kind tokens (+ `kindMealStrong` from the Phase 7 token
  flag) and `textMuted`; bar and tint use `withOpacity`.
- **Filter state** (F9) is ephemeral UI state in the tab; the sheet's `Tümünü gör` passes it as a
  route param (`?link=item:<id>` / `?category=food`).

## Files written

- `docs/design/screens/expenses.md`
