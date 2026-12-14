---
name: travel-domain
description: trPlanner's travel domain model — trips, trip days, destinations, itinerary items and their types, places, transport, accommodation, meals, notes, reminders, and future expenses/documents — with relationships, invariants and edge cases. Use when designing or changing schemas, contracts, domain logic or screens that touch these concepts.
---

# Travel domain model

> Status: **proposed** baseline. Phase 0 turns this into the accepted schema ADR; later phases may
> refine it through ADRs. If code and this file disagree, check `docs/decisions/` and update this
> file in the same change.

## Ubiquitous language

| Term               | Meaning                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Trip**           | A journey with a name, date range, and one or more destinations. Owned by one user.                                                                                      |
| **Destination**    | A city/region within a trip (name, country code, optional coords, IANA timezone). Ordered.                                                                               |
| **Trip day**       | One calendar date within the trip's range. Has its own timezone (the zone the traveller is in that day; default = trip's primary zone).                                  |
| **Itinerary item** | One entry on a day's plan. The single record behind timeline rows, list rows and map markers.                                                                            |
| **Place**          | A real-world location the user saved (name, address, coords, category, provider ref). Can be scheduled into days via items, or sit unscheduled in the trip's saved list. |
| **Transport**      | Flight / train / bus / ferry / car / other leg with departure and arrival endpoints, each with its own timezone.                                                         |
| **Stay**           | Accommodation spanning check-in → check-out.                                                                                                                             |
| **Note**           | Free text attached to a trip, day, item, place, transport or stay.                                                                                                       |
| **Reminder**       | A request to be notified a fixed offset before an event time.                                                                                                              |
| **Expense**        | Money actually spent on the trip, in one currency, optionally linked to an item or stay.                                                                                  |
| **Expense budget** | A spending limit for one category in one currency within a trip.                                                                                                         |
| **Document**       | A PDF/JPEG/PNG/HEIC file kept only on this device, linked to the trip, an item or a stay (ADR 0024).                                                                      |

## Entities and relationships

```
User 1─* Trip 1─* Destination
          │ 1─* TripDay 1─* ItineraryItem *─0..1 Place
          │ 1─* Place                    (saved places for the trip)
          │ 1─* Transport ─1 ItineraryItem (type=transport, the timeline row)
          │ 1─* Stay      ─* ItineraryItem (check-in / check-out rows, kind=stay_event)
          │ 1─* Note      → target: trip | day | item | place | transport | stay
          │ 1─* Reminder  → target: item (incl. transport) | stay (check-in / check-out)
          │ 1─* Expense   → optional link: item (incl. transport) | stay
          │ 1─* ExpenseBudget (per category + currency)
          └ 1─* Document  → device-only; link: trip | item (incl. transport) | stay
```

Every row carries `user_id` and (below Trip) `trip_id`, so ownership and sync scope are one indexed
filter.

### Trip

`name` (required), `start_date`, `end_date` (`date`, inclusive, `end >= start`),
`primary_timezone` (IANA), `cover` (optional), timestamps.

- **Days are generated** from the date range on creation. Changing dates: add missing days; for
  removed days that contain items, **ask the user** (move items to another day / unschedule /
  cancel). Never delete items silently.
- Upcoming vs past: computed from `end_date` against _today in the trip's timezone_, not the device's.

### Destination

`name`, `country_code` (ISO 3166-1 alpha-2), `timezone`, optional `lat/lng`, `sort_key`. A trip has ≥1
destination (enforced in service). Destinations do not own days; a day's timezone is set
explicitly (UI can default it from the destination the user assigns to that day).

### Trip day

`date`, `timezone`, optional `title`, optional `destination_id`. Unique `(trip_id, date)`.

### Itinerary item

| Field                         | Notes                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| `day_id`                      | Nullable → item is _unscheduled_ (in the trip's ideas list).                                           |
| `kind`                        | `place` \| `meal` \| `transport` \| `stay_event` \| `activity` \| `note`. Discriminated union in code. |
| `title`                       | Required.                                                                                              |
| `description`                 | Optional.                                                                                              |
| `start_local`, `end_local`    | Optional local wall-clock datetimes (`YYYY-MM-DDTHH:mm`).                                              |
| `start_tz`, `end_tz`          | IANA zones; required when the matching local time is set. Default = day's tz.                          |
| `duration_minutes`            | Optional; for "about 2h" when no end time. If both end and duration exist, end wins.                   |
| `place_id`                    | Optional link to a Place (source of location/coords).                                                  |
| `location_text`, `lat`, `lng` | Optional ad-hoc location when no Place is linked.                                                      |
| `cost_minor`, `cost_currency` | Optional money.                                                                                        |
| `booking_ref`, `booking_url`  | Optional.                                                                                              |
| `sort_key`                    | Fractional index within the day. The user's order.                                                     |

Kind-specific detail lives in 1:1 tables keyed by `item_id`:

- **meal_details:** `meal_type` (`breakfast` \| `brunch` \| `lunch` \| `dinner` \| `coffee` \| `snack` \| `drinks`),
  `party_size` (1-30), `website`. Reservation time, cost, booking ref and location stay on the item
  (ADR 0018); `id` = the item id.
- **transport:** see below (the item is the timeline row, `transport` holds the leg).
- **stay_event:** `stay_id`, `event` (`check_in` \| `check_out`).

Invariants:

- Ordering is by `sort_key`. When a user sets/changes a time, the UI proposes a position consistent
  with chronology (it may reposition the item), but it never reorders _other_ items on its own.
- Moving an item to another day: change `day_id`, assign a new `sort_key` in the target day,
  **keep the wall-clock time** but re-check its date part (the date becomes the target day's date).
- Deleting a Place used by items: ask — unlink (keep item, copy location text) or delete items too.

### Place

`name`, `category` (`attraction` \| `restaurant` \| `cafe` \| `bakery` \| `bar` \| `shop` \| `museum` \|
`park` \| `viewpoint` \| `other`), `address`, `lat`, `lng`, `provider`, `provider_place_id`,
`website`, `phone`. Places are trip-scoped (no global library in v1). Map markers for a day = that
day's items with a location (via place or ad-hoc coords), in `sort_key` order.

### Transport

`mode` (`flight` \| `train` \| `bus` \| `ferry` \| `car` \| `other`), `carrier`, `number`
(flight/train number), `from_name`, `from_code` (IATA/station code), `to_name`, `to_code`,
`depart_local` + `depart_tz`, `arrive_local` + `arrive_tz`, `booking_ref`, `seat`, `coach`,
`terminal`, `gate`, `notes`, optional coords for both endpoints.

- The item sits on the **departure** day. Overnight/long-haul arrival may be on a later date — show
  "+1" style indicators and also surface the arrival on the arrival day's timeline as a derived,
  read-only row (not a second record).
- Duration = instant(arrive) − instant(depart), computed across zones.

### Stay

`name`, `address`, `lat/lng`, `check_in_local` + `tz`, `check_out_local` + `tz`, `booking_ref`,
`website`, `phone`, `email`. Generates two `stay_event` items (check-in day, check-out day); every
day in between shows the stay as context ("Staying at …") derived, not stored.

### Note

`trip_id` (always), `day_id` / `item_id` / `stay_id` (at most one; none = trip-level note), `body`
(plain text, 1-10000 chars; links and phones detected in-house, ADR 0017), `pinned`. A transport note
is an `item_id` note. Item/stay delete tombstones its notes; removing a day moves its notes to the trip.

### Reminder

ADR 0021: `trip_id`, exactly one of `item_id` / `stay_id` (transport is an item), `anchor`
(`start` for items; `check_in` \| `check_out` for stays), `offset_minutes` 0..10080 (offset only,
no absolute time), `enabled`. Max 5 live reminders per target (device rule only). Item/stay/trip
delete tombstones its reminders; removing a day does not. Fire instant is computed on device; see
`notifications-reminders`.

### Expense

ADR 0023: `trip_id`, optional `item_id` **or** `stay_id` (at most one; transport is an item; no
`day_id`), `category` (`accommodation` \| `transport` \| `food` \| `activities` \| `shopping` \|
`fees` \| `other`), `amount_minor` (integer 1..10^13, required), `currency` (ISO 4217, required),
`spent_on` (`date`, optional), `title` (1-200, optional), `note` (1-2000 plain text, optional).
The link is mutable; `trip_id` is not. Item/stay `cost_minor` is a planned cost and is not counted.

- **Currencies are never merged or converted:** all totals (trip, per day by `spent_on`, per
  category) are per currency. No home currency, no rates, no FX API.
- Item/stay/trip delete tombstones its expenses (server cascade, device live-parent join; the
  delete dialog shows count + per-currency sum). Removing a day does nothing. A link to an
  already-deleted target is dropped and the expense kept live. "Restore with my edits" for a
  remotely deleted item/stay re-creates its hidden linked expenses under the restored id.

### Expense budget

ADR 0023: `expense_budgets` row per (`trip_id`, `category`, `currency`) with `amount_minor`
(1..10^13). Category and currency are immutable (change = delete + create); only the amount is
updatable. Compared only with expenses of the same trip, category and currency. No overall trip
budget. No server UNIQUE: duplicates from offline devices are shown with a warning and the live row
with the smallest id is effective. Trip delete tombstones budgets.

Money input (ADR 0023 Part 7): `toMinorUnits` accepts thousands separators per currency digits and
rejects excess decimals instead of rounding.

### Document

ADR 0024: **device-only**. A file in the app-private directory (`<uuidv7>.<ext>`) plus a row in the
local `documents` table (SQLite V9). No `version`, `server_seq`, outbox, API route or Postgres table;
never synced, never uploaded. Types PDF/JPEG/PNG/HEIC, checked by MIME and magic bytes; 10 MB per
file, 50 MB per trip. Link: the trip (both ids null), one item (incl. transport) or one stay, never
both. Deleting the target or the trip deletes its documents and files (not restorable; the dialog
names the count). Logout keeps them. Losing the phone loses them. Orphan files/rows are swept at
startup.

### Future (not MVP) — keep the model open for

- Document sync across devices (needs a file-sync ADR and a "not on this device" state).

## Edge cases to remember

- Single-day trips; trips longer than 60 days (performance of day lists).
- Trips crossing the International Date Line (a day's tz changes; two consecutive days may have
  very different offsets).
- Items without time, without location, without anything but a title.
- Two items at the same time (allowed; show overlap, don't block).
- Editing trip dates when items exist on removed days.
- Transport arriving before it departs in local time (westbound flights) — valid.
