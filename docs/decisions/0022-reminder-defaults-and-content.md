# ADR 0022 — Default reminders and lock-screen content

- **Status:** Accepted
- **Date:** 2026-12-13 (proposed and accepted)
- **Phase:** 8 — Notifications & reminders

## Context

Spec decisions #2 (default reminders) and #3 (notification content on the lock screen). AGENTS §2.2
"The user decides" — the app must not create plan data on its own. Notifications are visible on a
locked phone, often in public (airport, hotel lobby). Booking references are effectively
credentials at many airlines (booking ref + surname = manage the booking). Expo/Android: channel
lock-screen visibility can hide the body; iOS has a system-wide "Show Previews" setting we do not
control.

## Part 1 — Default reminders (decision #2)

### Option A — None by default

- Nothing is created until the user adds a reminder. Simple; users may forget to add one for a
  flight.

### Option B — Suggested preset, user confirms (recommended)

- No reminder is ever created automatically. The reminder editor shows presets ordered per kind with
  one marked "Önerilen" (table below). One tap adds it.
- After saving a **new timed transport or new timed stay**, the save toast offers the suggested
  preset as a one-tap action (flight "Kalkıştan 3 saat önce hatırlat", other transport "Kalkıştan
  1 saat önce hatırlat", stay with a check-in time "Girişten 3 saat önce hatırlat", stay with only a
  check-out time "Çıkıştan 1 saat önce hatırlat"), only when that fire time is still in the future.
  Never offered for plain items (meals, activities, places): there the suggestion is only the
  "Önerilen" tag. Dismissible; nothing happens if ignored. Copy and flow: screen spec F8/S5.

| Target                                      | Suggested                                       |
| ------------------------------------------- | ----------------------------------------------- |
| Flight                                      | 3 saat önce                                     |
| Train / bus / ferry / car / other transport | 1 saat önce                                     |
| Stay check-in                               | 3 saat önce (only when a check-in time is set)  |
| Stay check-out                              | 1 saat önce (only when a check-out time is set) |
| Meal, activity, place                       | 30 dk önce                                      |

### Option C — Auto-created defaults the user can remove

- Rejected: the app would create records the user did not ask for (AGENTS §2.2), and every new
  flight would also need a permission prompt at creation time.

**Recommendation: B.** It keeps the user in charge and costs only a label and a toast action.

## Part 2 — Lock-screen content (decision #3)

### Option A — Full details incl. booking ref and seat

- Most convenient at the gate. Cons: exposes a credential-like code and travel plans on a locked
  screen; also stored in the OS notification store.

### Option B — What, when, where; no booking ref, seat or costs (recommended)

- Title: title + local time in the event zone with its city **always** shown, e.g.
  "Uçuş TK1035 · yarın 10:15 kalkış (İstanbul saati)". The city label is shown even when it equals
  the device zone, so the text (and therefore the deterministic key, ADR 0021) never depends on the
  device zone and a phone zone change needs no reschedule.
- Body: practical, non-secret: transport "İstanbul Havalimanı – Budapeşte · Terminal 1, Kapı F4";
  stay address; item `location_text`. Separators are " · " and " – ", never "→" (screen readers
  announce it as "sağ ok"). Exact templates: `docs/design/screens/reminders.md` S4, which owns the
  copy. Never `booking_ref`, `booking_url`, seat, coach, cost, notes body.
- The booking ref is one tap away (the tap opens the item sheet with its copy button).
- Android channel `lockscreenVisibility` stays default (`PRIVATE` behaviour is then governed by the
  user's system setting).

### Option C — User setting "show details on lock screen"

- Rejected for v1: a settings screen and two content paths for a marginal gain. Deferred.

**Recommendation: B.**

## Decision

Accepted by the user on 2026-12-13:

> "defaults = 'suggested preset the user confirms' ('Önerilen' label + one-tap toast action after
> saving a transport/stay; nothing auto-created); lock-screen content = what/when/where only (no
> booking ref, seat, cost, note text)."

- Defaults: Part 1 option B. Nothing is ever created without a user tap.
- Lock-screen content: Part 2 option B. Never `booking_ref`, `booking_url`, seat, coach, cost or
  note text in title, body or `data`.

Related UI addition approved in the same session (Phase 8 scope): timeline rows whose target has at
least one live, active reminder (enabled, resolvable, future fire time) show a small bell icon with
an accessibility label (copy from product-ux). It is derived from the same `reminders` rows; no new
data.

## Consequences

- Content is built by one pure mobile function (`features/reminders/content.ts`, Turkish copy from
  product-ux) and its output feeds the deterministic key (ADR 0021), so renaming an item replaces
  the scheduled notification.
- product-ux specifies the "Önerilen" label, the toast action and the exact title/body templates.
