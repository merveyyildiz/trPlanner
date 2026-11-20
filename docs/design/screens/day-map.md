# Screen spec — Day map, place search, saved places (Phase 6)

> Status: **draft for approval**. Scope: [Phase 6](../../phases/06-places-maps.md) only.
> Builds on [day-timeline.md](day-timeline.md) (Phase 5): same tokens, `PageHeader`, `DayStrip`,
> `TimelineList`/`TimelineRow`, `ItemDetailSheet`, `DayPickerSheet`, `Toast`, Turkish copy, 24 h times.
> Out of scope: offline tiles, routing/directions, clustering, a cross-trip place library.

## Summary

The day map is **another view of the same records** as the timeline. Markers come from the
day's items (`sort_key` order) that resolve to coordinates (linked place coords, else the item's
`lat/lng`). There is no marker store. The map is optional: the list keeps working with no
network, no permission, a failed map SDK, on web, and with a screen reader. The app never picks,
suggests or reorders places. Search finds what the user typed; the user picks where it goes.

> **Decided by the user on 2026-11-20:** layout option **B (map/list toggle, list as default)**.

## Decision #2 — Day screen layout (user decides)

**A. Map + draggable bottom sheet (peek / half / full) holding the day list**

- Pros: map and list visible together; a familiar Maps-app pattern.
- Cons:
  - **Gesture stacking.** Sheet drag, list scroll, 300 ms long-press reorder and pull-to-refresh
    would all be vertical gestures in one area. `react-native-reorderable-list` (ADR 0011) has
    not been verified inside `@gorhom/bottom-sheet` v5 with Gesture Handler 3. This is the same
    unknown ADR 0011 flagged, but harder. Auto-scroll at the sheet edge fights the sheet's own drag.
  - **Small screens.** On a 667 pt phone, header + strip + tab bar leave about 520 pt. At "half",
    that is about 250 pt of map and 2 rows of list. At 200% text size, one row.
  - **Accessibility.** Snap points are hard to use with VoiceOver/TalkBack, and the map behind
    the sheet competes for focus.
  - **Web.** There is no map on web, so the sheet would sit over an empty area.
  - **Cost.** The map stays mounted while the user only reads the list (memory, battery, tiles).
    Offline, half the screen is wasted.

**B. Map/list toggle; list is the default (recommended)**

- Pros:
  - The Phase 5 list, with its drag, a11y actions and pull-to-refresh, stays exactly as built.
  - The map gets the full screen.
  - Works on small screens and at 200% text.
  - Offline, permission-denied, web and screen-reader paths all fall back to the list. The list
    is complete on its own.
- Cons: the user can't see both at once. Mitigations:
  - selection persists across the toggle;
  - marker numbers match the list;
  - a selected-item card on the map shows the essentials and has `Önceki`/`Sonraki`.

**C. List with a collapsible map header (about 200 pt) that scrolls away.** This puts a pannable
map inside a scrolling list (pan vs scroll conflict). The map is too small to be useful and too
big to ignore. Not recommended.

**Recommendation: B.** It is the only option with no new gesture risk on top of the unverified
drag stack, and it keeps the list as the reliable surface the product rules require. Revisit A
later if real use shows people want both views at once.

The rest of this spec assumes **B**. With A, the Map, Selection and State sections still apply;
only the toggle is replaced by snap points.

## Flows

**F1 Open the day map**

1. On the day screen, tap the floating `Harita` pill. The map view replaces the list in place.
   The header and day strip stay.
2. First open of this day in the session: fit to markers. Later opens restore the last camera
   for this day.
3. If an item is selected, centre on it without changing zoom, and show its card.
4. Tap `Liste` to go back. The list scrolls to the selected row and highlights it.
5. The chosen view (Liste/Harita) is remembered for the app session and applies across days.
   It is not persisted.

**F2 Marker ↔ list selection**

1. Tap a marker. `selectedItemId` is set, the marker shows its selected state, the selected card
   slides up, and a `selection` haptic fires.
2. Tap the card body or `Ayrıntılar`. The `ItemDetailSheet` opens (Phase 5).
3. Tap `Önceki`/`Sonraki` on the card to move through located items in `sort_key` order. The
   camera follows.
4. Tap the map background or the card's `✕`. The item is deselected and the card hides.
5. In the list, tapping a row opens the detail sheet (unchanged) **and** sets `selectedItemId`.
   Switching to the map shows that item selected and centred.
6. Selection clears on day change, when the item is deleted, or when the item moves to another
   day or to ideas.

**F3 Search and add a place**

1. Entry points:
   - `Yer ara` in the map controls or in the map empty state;
   - `Ekle` → `Yer ara` (the add sheet gets a second option next to the Phase 5 quick add);
   - `+ Yer ekle` in the Yerler tab.
2. The search sheet opens at 92% with the field focused.
3. Search starts at 2 characters, debounced 300 ms. Earlier requests are cancelled. The bias
   point is the map centre, else the day's destination, else the trip's first destination. It is
   never device location unless the user taps `Yakında ara` (F6).
4. Tap a result. Step 2 ("Nereye?") slides in:
   - Target chips: the current day (preselected), other days (horizontal scroll), `Fikirler`, and
     `Sadece kaydet`. From the Yerler tab, `Sadece kaydet` is preselected.
   - Optional `Saat ekle`. It is hidden for `Fikirler` and `Sadece kaydet`.
5. Tap `Ekle`. In one local transaction (SQLite + outbox):
   - Create the Place, or reuse it if `provider_place_id` is already saved in this trip.
   - Create an item with `kind=place`, `place_id`, the title = place name, and the day's zone.
   - Placement follows the Phase 5 F1 step 3 rule: timed after the last start ≤ new start;
     untimed at the end. Only the new key is written.
6. The sheet closes. Toast: `Kolezyum, Gün 3'e eklendi` with `Göster`, which selects the item.
   The new marker drops in on the map and the row fades in on the list.
7. Errors:
   - The network drops mid-search: the sheet switches to the offline state and keeps the typed
     text.
   - The local write fails: toast `Eklenemedi. Tekrar dene.`, and the sheet stays open on step 2.

**F4 Manual place entry (works offline)**

1. Tap `Elle ekle` (in the search sheet footer and the offline state). Fields:
   - `Ad*` (prefilled with the search text);
   - `Adres` (optional);
   - `Tür` (optional category chips, default `Diğer`).
2. Then step 2 as in F3. The Place is saved with no coordinates. The item shows `Konum yok` (S1)
   and has no marker. A toast says `Eklendi. Konumu internet varken ekleyebilirsin.`

**F5 Attach a location later**

1. On a row or detail sheet showing `Konum yok`, tap `Konum ekle`. The search sheet opens in
   **attach mode**, prefilled with the place name and address.
2. Picking a result updates the **existing** Place: coords, address if empty, provider ref.
   It never creates a second Place.
3. Every item linked to that place gets a marker. Offline: `Konum ekle` is disabled with the
   hint `İnternet gerekli`.

**F6 Location permission ("Konumumu göster" / "Yakında ara")**

1. Permission is requested only when the user taps one of those two controls. It is never
   requested on launch or on opening the map. Foreground "when in use" only.
2. Undetermined: show the OS dialog. Granted: the blue dot appears and the camera animates to the
   user (or the search uses that point).
3. Denied, can ask again (Android): toast `Konum izni verilmedi. Plan konumsuz da çalışır.`
4. Blocked (iOS denied / Android "don't ask again"): a dialog with `Konum izni kapalı` and
   `Ayarları aç` (`Linking.openSettings`) / `Vazgeç`.
5. Device location services off: toast `Telefonun konum servisi kapalı.`
6. On any failure the map and search keep working. `Yakında ara` falls back to the map centre.

**F7 Remove a place from a day**

1. Open the detail sheet of a `place` item → `Günden çıkar`. A dialog asks
   `"Kolezyum" ne olsun?`:
   - `Fikirlere taşı`: unschedule, keeping the item and its time (Phase 5 F3);
   - `Günden sil`: tombstone the item; the Place stays in Yerler;
   - `Vazgeç`.
2. A toast with `Geri al` (5 s) follows either choice. The marker leaves and the remaining
   numbers update.

**F8 Delete a saved place (Yerler tab)**

1. Row `⋯` → `Yeri sil`. If no items use the place: delete it, with a toast and `Geri al`.
2. If items use it: `"Kolezyum" 2 planda kullanılıyor.` with these choices:
   - `Yeri sil, planları koru`: unlink, copy the name and address into `location_text`, keep the
     item coords;
   - `Yeri ve planları sil`;
   - `Vazgeç`.
3. Nothing is deleted without one of these explicit choices.

## Screens

### S1 Day screen — list view (Phase 5 S1 plus these changes)

- **Floating `Harita` pill**:
  - bottom centre, 16 pt above the tab bar, 48 pt tall;
  - `surfaceRaised` with `elevation.md`, map icon + label in `text`;
  - hidden during a drag and while the keyboard is open;
  - the list gets bottom padding of 80 pt so the add row is never covered.
- **Order number in the node.** Each timeline node shows the item's 1-based position
  (`labelSmall` 700, tabular) so it matches the markers. Untimed hollow nodes show the number in
  `textMuted`.
- **Location line states** (all kinds except `note`):
  - place with coords: pin + name/address;
  - text but no coords: pin + text + muted `· Haritada yok`;
  - nothing: muted `MapPinOff` + `Konum yok` and, for `place` items, a `Konum ekle` text button
    (44 pt).
- **Selected-row highlight** (set from the map): `surfaceTint` background plus a 2 pt `accent`
  left edge for 1.5 s, then the edge stays and the tint fades. Cleared on deselect.
- **Add sheet**: `Hızlı ekle` (Phase 5 form) | `Yer ara`.

### S2 Day screen — map view

From top to bottom:

1. `PageHeader` (unchanged).
2. A compact `DayStrip` on a white bar. Changing day keeps the map view.
3. The map fills the remaining space. Overlays on it:
   - **Top left:** the order-line legend chip `Sıra çizgisi · yol tarifi değil` (`labelSmall`,
     `surfaceRaised`, 32 pt visual, 44 pt hit). Tapping it shows a tooltip: "Çizgi planındaki
     sırayı gösterir. Gerçek yol ya da süre değildir." When items lack coordinates, a second chip
     shows `2 öğe haritada yok` (warning icon). It opens S5.
   - **Right edge, column of 44 pt round buttons:** `Tümünü göster` (fit), `Konumumu göster`,
     `Yer ara`.
   - **Bottom:** the selected card (S3) when there is a selection. The `Liste` pill sits above it,
     or at the bottom when nothing is selected.
4. Set `mapPadding` to the overlay sizes (bottom = card height + pill) so the provider logo and
   attribution are never covered and fits respect the overlays.

**Markers** (derived: `deriveDayMarkers(items) → {itemId, number, kind, coord}[]`, a pure function
in `packages/shared`):

- **Number**: the item's 1-based position in the day's full `sort_key` list, the same number as
  the list node. Gaps (1, 2, 4) honestly signal that item 3 has no location.
- **Default**:
  - a 32 pt white (`surfaceRaised`) disc;
  - a 3 pt ring in the kind colour;
  - the number in `text` (`labelLarge` 700, tabular, `maxFontSizeMultiplier` 1.3);
  - a 16 pt kind-icon badge at the bottom right;
  - a soft shadow so it holds on any tile;
  - a transparent 44 pt hit area.
- **Selected**:
  - a 44 pt `accent` disc with a white number (≥ 4.5:1);
  - the kind ring stays outside;
  - highest z-index;
  - a title pill below (`labelMedium`, truncated to about 24 characters).
  - On Android, set `tracksViewChanges` to true only for the frame of the change, then back to
    false.
- **Same coordinates** (the same place twice in a day): one marker labelled `2·5`. The card shows
  `Aynı yerde: 2, 5` with a switcher. This is not clustering.
- **Ideas view (`Fikirler`)**: markers have no numbers (icon only) and there is no line, because
  ideas have no day order.

**Order line**: straight segments between consecutive **located** markers in `sort_key` order.
Style: 3 pt `accent` dashed (8/6) with a 1 pt white casing, under the markers. Not tappable, no
arrows, no distances, no durations.

**Camera**:

- Fit on the first open per day, and when the set of located items changes (add/remove/attach),
  **only if** the user has not panned since the last fit. Otherwise the `Tümünü göster` button
  pulses once.
- A single marker uses zoom ≈ 15.
- Editing a title or time never moves the camera.

### S3 Selected-item card (map view)

- A 16 pt radius card with side margins of 12 pt. Contents:
  - row 1: number badge + kind badge + `✕`;
  - title (`titleMedium` 700, 2 lines);
  - time `09:30–11:00` or `Saatsiz`;
  - address (1 line).
- Actions: `Ayrıntılar` (secondary), `Önceki` / `Sonraki` (44 pt icon buttons; disabled at the
  ends). Swiping the card horizontally does the same.
- A long-press on the address copies it (Phase 5 behaviour).

### S4 Place search sheet (92%)

1. Header: `Yer ara` (or `Konum ekle` in attach mode) and `Kapat`.
2. Search field (`search` return key, clear button). Below it, the `Yakında ara` chip.
3. Results: 64 pt rows with category icon, **name** (`titleSmall`), address (`bodySmall`, 1 line),
   and category label (muted). Saved places get a `Kayıtlı` chip and are reused.
4. Footer, always visible:
   - the attribution slot (`Sonuçlar: <sağlayıcı>` + logo if the ADR's provider terms require it);
   - the `Elle ekle` text button.
5. Step 2 (`Nereye?`): target chips, `Saat ekle`, and the primary button `Ekle`, which changes to
   `Fikirlere ekle` / `Kaydet` to match the target.

| State              | Shows                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Idle / < 2 chars   | `Müze, kafe, adres… En az 2 harf yaz.`                                                                                                               |
| Loading            | 3 skeleton rows. Previous results stay at 50% opacity while a new query loads.                                                                       |
| Results            | List as above                                                                                                                                        |
| No results         | `"xyz" için sonuç yok. Yazımı kontrol et ya da yeri elle ekle.` + `Elle ekle`                                                                        |
| Error (5xx/proxy)  | `Arama şu an çalışmıyor. Biraz sonra tekrar dene ya da yeri elle ekle.` + `Tekrar dene`                                                              |
| Rate limited (429) | `Çok sık arandı. Birkaç saniye sonra tekrar dene.`                                                                                                   |
| Offline            | Field disabled (still readable). Banner: `Arama için internet gerekli. Yeri şimdi elle ekleyip konumunu sonra ekleyebilirsin.` + primary `Elle ekle` |

### S5 "Haritada yok" sheet

This sheet lists the day's items that have no coordinates, in order, with their numbers. Each row:
title + `Konum ekle` (place items, online) or `Düzenle`. This way no item is ever silently missing
from the map.

### S6 Yerler tab — saved places (replaces the placeholder)

- `PageHeader` with subtitle `Yerler`. Then a search-in-list field (local filter, works offline)
  and a primary `+ Yer ekle` (opens S4, which offers `Elle ekle` when offline).
- Sections:
  - `Planda`: places linked to at least one scheduled item, ordered by first day. Rows show
    `Gün 2 · Gün 4`.
  - `Planlanmamış`: places used only by ideas, or by nothing. Rows show `Fikirlerde` or
    `Henüz bir günde değil`.
- Row (64 pt): category icon, name, address (1 line), usage line, and `MapPinOff`
  `Konum yok` when there are no coords. Tap opens the place sheet with name, address,
  category, the list of uses, and these actions:
  - `Güne ekle` (opens `DayPickerSheet` + optional time, then creates an item);
  - `Fikirlere ekle`;
  - `Konum ekle` (when there are no coords);
  - `Düzenle` (name/address/category);
  - `Yeri sil` (F8).
- Empty: `Henüz kayıtlı yer yok` / "Gitmek istediğin yerleri ara ya da elle ekle; sonra
  günlere yerleştir." / `Yer ara`. Filtered empty: `"xyz" ile eşleşen yer yok` + `Aramayı temizle`.
- Loading: 4 skeleton rows on the first SQLite read only. Error: `Yerler cihazdan okunamadı.` +
  `Tekrar dene`.
- No trip-wide map here (not in scope). Recorded as a Deferred idea.

### Map states (S2)

- **Loading** (SDK/tiles): a `surface` placeholder with a faint grid. The markers, the card and
  the `Liste` pill are already interactive once the map is ready. No full-screen spinner.
- **Empty day** (no located items):
  - The map centres on the day's destination coords, else the trip's first destination, at city
    zoom.
  - Centred card: `Bu günde haritada gösterilecek yer yok` / "Bir yer ara ya da listedeki
    öğelere konum ekle." / `Yer ara`.
  - If the day has items without coords, add `Listeyi göster`.
  - If there are no destination coords at all, show the card on a plain `surface` with no map.
- **Offline**:
  - The map still renders (whatever tiles the OS has cached) with markers.
  - A top banner (warning tint, not dismissible while offline): `Harita için internet gerekli —
planın listede duruyor.` + `Listeye dön`.
  - `Yer ara` and `Konum ekle` are disabled with `İnternet gerekli`. `Konumumu göster` stays
    enabled (GPS works offline).
- **Map failed** (SDK error, missing key, or not ready after 10 s): the map area is replaced by
  `Harita açılamadı. Planın listede duruyor.` + `Listeye dön` + `Tekrar dene`. The day strip and
  data are unaffected.
- **Permission denied**: no blue dot, and `Konumumu göster` shows a slash icon. Tapping it again
  opens the F6 step 4 dialog.
- **Syncing / conflict**: `SyncIndicator` only. Markers update live from SQLite after a pull, and
  numbers follow the new `sort_key`. The camera does not move.
- **Web**: `react-native-maps` does not run on web.
  - Hide the `Harita` pill.
  - Show a one-line muted notice under the day strip, dismissible for the session: `Harita
yalnızca telefon uygulamasında. Planın aşağıda, tam liste olarak.`
  - Search, manual entry and Yerler work on web.

## Interactions

| Gesture                        | Result                                           | Motion                                                       | Reduce motion                              |
| ------------------------------ | ------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------ |
| Tap `Harita` / `Liste`         | Swap the view; selection kept                    | crossfade 200 ms `easing.standard`                           | instant                                    |
| Tap marker                     | Select; card up; `selection` haptic              | marker scale spring (damping 18); card 220 ms; camera 300 ms | no scale; instant camera; card fade 150 ms |
| Tap map background / `✕`       | Deselect                                         | card down 180 ms                                             | fade                                       |
| `Önceki`/`Sonraki`, card swipe | Select neighbour (located, `sort_key`)           | camera 300 ms; card content crossfade 150 ms                 | instant                                    |
| `Tümünü göster`                | Fit to markers                                   | camera 400 ms                                                | instant                                    |
| Debounced typing               | Search after 300 ms, ≥ 2 chars; cancels previous | skeleton                                                     | —                                          |
| Pick result                    | Step 2 slides in from the right                  | 220 ms                                                       | fade                                       |
| `Ekle`                         | Write; sheet closes; toast; marker drops in      | marker scale 0.6→1 200 ms                                    | appear                                     |

- The pill and the card use `PressableScale` (0.98). Map pan, zoom and rotate are native. Tilt
  is disabled (keeps numbers legible).
- Keyboard: the search sheet keeps results above the keyboard, and `Enter` dismisses the keyboard
  without picking a result.

## Accessibility

- **The list is the accessible path.** Everything the map shows (order, location, missing
  locations) is in the list rows and S5.
- The map container is `accessible={false}` with the label `Günün haritası, 4 yer`. Markers are
  still exposed with the label `"3, Kolezyum, Yer, 09:30"` and the hint
  `"Seçmek için iki kez dokun"`.
- The order line and the tile layer are hidden from assistive tech.
- Pill: role `button`, label `Haritayı göster` / `Listeyi göster`. It sits right after the summary
  card in focus order. On selection, announce `"Kolezyum seçildi, 4 yerden 3."`
- Card: one grouped element plus separate buttons. `Önceki`/`Sonraki` labels include the target
  title. `accessibilityActions` provides `increment`/`decrement` for swipe.
- Search results: role `button`, label `"Kolezyum, Piazza del Colosseo, Turistik yer, kayıtlı"`.
  The offline state announces its banner. Disabled controls carry `accessibilityState.disabled`
  plus the hint `İnternet gerekli`.
- All targets are ≥ 44 pt. Map control buttons are 44 pt and markers have 44 pt hit areas.
- Dynamic type: the card and sheet text scale. The card grows upward and is capped at 50% of the
  map height, then scrolls inside. Marker numbers are capped at 1.3×.
- Contrast:
  - marker numbers: `text` on white, and white on `accent`, both pass;
  - the legend chip and banners use body tokens.
  - **Flag:** kind colours (e.g. `kindPlace #4AAF7C`, `kindMeal #E8843A`) are below 3:1 on white,
    so they are used only as the ring. Kind is never conveyed by colour alone (icon + label in the
    card, list and screen-reader label). Darker "strong" kind variants for icon glyphs need token
    approval.

## Copy

| Key              | Turkish                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| toggle           | `Harita` · `Liste`                                                                                                    |
| order legend     | `Sıra çizgisi · yol tarifi değil`                                                                                     |
| no coords        | `Konum yok` · `Haritada yok` · `2 öğe haritada yok` · `Konum ekle`                                                    |
| offline map      | `Harita için internet gerekli — planın listede duruyor.`                                                              |
| map failed       | `Harita açılamadı. Planın listede duruyor.`                                                                           |
| added            | `Kolezyum, Gün 3'e eklendi` · `Fikirlere eklendi` · `Yerlere kaydedildi` · `Göster`                                   |
| manual added     | `Eklendi. Konumu internet varken ekleyebilirsin.`                                                                     |
| remove prompt    | `"Kolezyum" ne olsun?` · `Fikirlere taşı` · `Günden sil` · `Vazgeç`                                                   |
| delete place     | `"Kolezyum" 2 planda kullanılıyor.` · `Yeri sil, planları koru` · `Yeri ve planları sil`                              |
| permission       | `Konum izni kapalı` / "Konumunu haritada görmek için Ayarlar'dan izin ver. Plan konumsuz da çalışır." · `Ayarları aç` |
| iOS usage string | `Konumunu yalnızca sen istediğinde haritada göstermek ve yakındaki yerleri aramak için.`                              |
| categories       | `Turistik yer` `Restoran` `Kafe` `Fırın` `Bar` `Mağaza` `Müze` `Park` `Manzara` `Diğer`                               |

## Notes for architect / data model

- **Selection state.** One `selectedItemId` scoped to the day screen, shared by list and map, and
  separate from "detail sheet open". Today `DayScreen` uses `selectedId` for both and must split
  them. With option B both views live in `DayScreen`, so lifted state or context is enough.
  Zustand (named in the `maps` skill) is a new dependency: architect to decide.
- **Marker derivation.** A pure `deriveDayMarkers` that resolves coords as linked place, else item
  `lat/lng`, and numbers by position in the full day list. Tests cover gaps, same-coord merge,
  ideas (unnumbered) and `note` items.
- **Destination coords.** The empty-day centre needs coordinates. ADR 0013's `cities.ts` has none.
  Add `lat/lng` to the bundled list and fill `destination.lat/lng` from it. This needs an ADR
  amendment.
- **Categories.** Use the `travel-domain` enum as is. The provider category maps to it on the
  server (unknown → `other`).
- **Kind on add.** Always `place` in Phase 6 (no auto-kind from category).
- **Dedupe.** Unique `(trip_id, provider, provider_place_id)` where the provider ref is not null.
- **Attribution.** The search response should carry an `attribution` field so the UI slot is
  provider-agnostic.

## Open questions

1. Layout: **B (toggle, recommended)**, A (bottom sheet) or C?
2. Should marker numbers be the position in the full day list (recommended; matches the list
   nodes and shows gaps) or `1..n` over located items only?
3. Should `note` items count in numbering? Recommended: yes, for one consistent rule.
4. Add the number to the timeline nodes (needed for the match) — OK to change the Phase 5 node?
5. Keep `Sadece kaydet` (save to Yerler with no item) as a search target?

## Files written

- `docs/design/screens/day-map.md`
