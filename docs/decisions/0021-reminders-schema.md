# ADR 0021 — Reminders: schema, sync, cascades, fire-time rules and deterministic keys

- **Status:** Accepted
- **Date:** 2026-12-13 (proposed and accepted)
- **Phase:** 8 — Notifications & reminders

## Context

The spec puts a `reminders` table in the sync registry and asks for pure shared functions for fire
time, desired set and deterministic keys. Existing decisions that shape it:

- ADR 0018: a transport leg **is** an `itinerary_items` row (kind `transport`, departure =
  `start_local/start_tz`); stays are stored once with `timezone`, `check_in_date` +
  optional `check_in_time`, `check_out_date` + optional `check_out_time`; check-in/out rows are derived.
- ADR 0017: exclusive arc of nullable FK columns (notes), proven in 7b on both databases.
- ADR 0004: DST gap resolves forward, overlap resolves to the earlier occurrence (`toInstant`).
- 7a/7b lessons (STATUS): separate child deletes queued on the device can apply while the parent
  delete conflicts and lose data; children are hidden by a **live-parent join** on read, the server
  cascades. 7b leftover (a): a Postgres CHECK violation inside a push returns 500 for the whole
  batch, so every DB CHECK must be mirrored in Zod, and no constraint may be violable by valid
  offline input (no UNIQUE that two offline devices can both satisfy locally).

## Part 1 — Target

### Option A — Exclusive arc + anchor (recommended)

- `item_id` / `stay_id` nullable FKs, exactly one set; `anchor` says which time of the target:
  `start` (item; for transport = departure), `check_in`, `check_out` (stay).
- Pros: same pattern as notes (real FKs, plain index per target, reused cascade/lookup code). A
  stay's two anchors need no fake ids. Cons: one column per future target (places have no time, so
  none is expected).

### Option B — `target_type` + `target_id` (the skill's sketch: `item | transport | stay_check_in | stay_check_out`)

- No FK, `transport` would be a second way to point at the same item (ADR 0018 made transport an
  item). Rejected for the same reasons ADR 0017 rejected it.

**Recommendation: A.**

## Part 2 — When: offset vs absolute

### Option A — Offset only (recommended)

- `offset_minutes` 0..10080 (0 = at the event time, max 7 days = existing `DurationField` max).
  Presets 1 day / 3 h / 1 h / 30 min / at time; "custom" = custom offset (days/hours/minutes).
- The reminder follows the event automatically when it moves — exactly the exit criterion.
- Offsets are **absolute durations** (subtracted from the event instant), so "1 gün önce" on a
  DST-change night is 24 real hours, possibly 1 h off the same wall time. Documented, tested.

### Option B — Offset **or** absolute `absolute_local` + `absolute_tz`

- Allows "the evening before at 20:00". Cons: an absolute reminder does not move with its event
  (moving a flight a day earlier leaves the reminder after the flight), needs its own validation,
  UI and tests. Can be added later as two nullable columns (additive migration).

**Recommendation: A** for v1; B goes to Deferred.

## Part 3 — Tables

### PostgreSQL `reminders` (migration `0006_reminders`, additive)

| Column           | Type / rule                                                                    |
| ---------------- | ------------------------------------------------------------------------------ |
| `id`             | `uuid` PK (client UUIDv7)                                                      |
| `user_id`        | `uuid NOT NULL` → `users` ON DELETE CASCADE                                    |
| `trip_id`        | `uuid NOT NULL` → `trips`                                                      |
| `item_id`        | `uuid NULL` → `itinerary_items`                                                |
| `stay_id`        | `uuid NULL` → `stays`                                                          |
| `anchor`         | `text NOT NULL`                                                                |
| `offset_minutes` | `integer NOT NULL`                                                             |
| `enabled`        | `boolean NOT NULL DEFAULT true`                                                |
| sync columns     | `version`, `server_seq`, `created_at`, `updated_at`, `deleted_at` (as `notes`) |

Checks: `reminders_single_target_check` `num_nonnulls(item_id, stay_id) = 1`;
`reminders_anchor_check` `(item_id IS NOT NULL AND anchor = 'start') OR (stay_id IS NOT NULL AND
anchor IN ('check_in','check_out'))`; `reminders_offset_check` `offset_minutes BETWEEN 0 AND 10080`.
Indexes: `user_id`, `trip_id`, `item_id`, `stay_id`, `(user_id, server_seq)`, partial
`deleted_at IS NOT NULL`, `trip_id WHERE deleted_at IS NULL`.
**No UNIQUE** on (target, anchor, offset): two offline devices may add the same preset; duplicates
are collapsed when computing the desired set (Part 5) and prevented in the editor.

### Zod (`packages/shared/src/contracts/reminders.ts`)

- `REMINDER_ANCHORS = ['start','check_in','check_out']`, `REMINDER_OFFSET_MAX = 10080`,
  `reminderTargetIssue({item_id, stay_id, anchor})` mirroring both CHECKs.
- `ReminderCreatePatch` (strict): `trip_id`, `item_id` (nullable, default null), `stay_id`
  (nullable, default null), `anchor`, `offset_minutes` int 0..10080, `enabled` (default true);
  superRefine with `reminderTargetIssue`.
- `ReminderUpdatePatch` (strict): `offset_minutes?`, `enabled?`. Target and anchor are immutable
  (change = delete + create).
- `ReminderWire`: all columns minus `user_id`.

### Sync registry

`reminders: { parents: ['trips', 'itinerary_items', 'stays'] }`, after `notes` (push order stays
parents-first). Every `Record<SyncEntity, …>` (API `ENTITY_APPLIERS`; mobile `conflict-resolver`
`TABLES`/`CREATE_FIELDS`, `trip-repository` `ENTITY_TABLE`/`upsertWireRow`, `getMaxServerSeq`)
fails to compile until wired — intended.

### SQLite V7 (`SCHEMA_VERSION = 7`, additive)

- `reminders`: same columns without `user_id`; `enabled INTEGER 0/1`; same CHECKs (SQLite syntax as
  V6 notes); indexes `server_seq`, `trip_id`, `item_id`, `stay_id`.
- `scheduled_notifications` (device-only, **not** synced, not in the registry):
  `key TEXT PK`, `reminder_id TEXT NOT NULL` (no FK: the projection must outlive a deleted reminder
  until it is cancelled), `trip_id TEXT NOT NULL`, `fire_at TEXT NOT NULL` (ISO UTC),
  `title TEXT NOT NULL`, `body TEXT`, `scheduled_at TEXT NOT NULL`. Index `reminder_id`.
- `ensureDatabaseOwner` owner switch deletes both tables' rows. Migration test: V6 DB with pending
  outbox rows upgrades to V7 unchanged.

## Part 4 — Server applier and cascades

- Create: trip must be live (else `NOT_FOUND`); target must be same user **and** same trip, else
  `NOT_FOUND` (no existence leak). Target already tombstoned → reminder stored **already
  tombstoned** (not rejected; unlike notes there is no user text to save, a reminder of a deleted
  event has no meaning). Any item kind may carry a reminder.
- Update: `offset_minutes`, `enabled`. Delete: soft.
- Cascades (same transaction, own version bump + `server_seq` each): item delete →
  `tombstoneRemindersOfItem`; stay delete → `tombstoneRemindersOfStay`; trip delete →
  `tombstoneRemindersOfTrip`. Day removal: **nothing** (the item becomes an idea and keeps its
  reminders; they are inactive while the item is unscheduled, Part 5).
- Conflicts: per-field 3-way merge on `offset_minutes` / `enabled` works unchanged. Conflict label
  (screen spec copy): "Hatırlatma zamanı" (`enabled` is not user-editable in Phase 8, so it needs
  no label).

## Part 5 — Device behaviour and pure functions

### Live-parent join (no separate deletes)

- Readers see a reminder only if it, its target and its trip are live (`VISIBLE` subquery like
  `notes/repository.ts`). Item/stay delete queues **no** reminder delete; the server cascade
  produces the tombstones on the next pull. If the parent never reached the server, its queued
  reminder writes are dropped and the rows tombstoned locally (copy of `dropQueuedNoteWrites`).
- Trip delete: `softDeleteTrip` also tombstones the trip's reminders locally (like notes today);
  "keep trip" restores them through the existing restore path.

### Event anchor resolution (shared, pure)

| Target            | Event time                                     | Inactive (no notification) when           |
| ----------------- | ---------------------------------------------- | ----------------------------------------- |
| item, `start`     | `start_local` + `start_tz`                     | no start time, or `day_id IS NULL` (idea) |
| stay, `check_in`  | `check_in_date`T`check_in_time` + `timezone`   | `check_in_time` null                      |
| stay, `check_out` | `check_out_date`T`check_out_time` + `timezone` | `check_out_time` null                     |

The editor does not offer reminders for an untimed target (untimed-state copy in
`docs/design/screens/reminders.md` S2, e.g. "Hatırlatma için önce bu öğeye saat ekle. …"); the
computation skips them defensively, and the UI lists an existing reminder as "Saat yok, bildirim
gönderilmeyecek" / "Fikirlerde, bildirim gönderilmeyecek" instead of hiding it. The screen spec
owns all copy.

### Fire time and desired set (`packages/shared/src/reminders/`)

```
fireAt   = toInstant(event.local, event.tz).instant − offset_minutes   (ADR 0004 gap/overlap rules)
desired  = reminders (visible, enabled, anchor resolvable)
         → collapse duplicates by (target, anchor, offset): keep the smallest id
         → drop fireAt <= now
         → sort by (fireAt, key) → take first N (50)
```

`now` is a parameter (no hidden clock); nothing reads the device zone.

### Deterministic key

```
key = "rem:" + reminderId + ":" + fireAtEpochMinutes + ":" + fnv1a32(contentFingerprint)
```

- `contentFingerprint` = the exact title + body strings (built by the mobile content function).
- Stable across runs and devices for the same inputs; changes when the event time, offset, or the
  visible content (e.g. item renamed) changes, so the OS copy is replaced instead of going stale.
- FNV-1a 32-bit is a ~10-line pure function in shared (not security-relevant; collisions only
  matter within one reminder id and one minute). No crypto dependency.
- The key is used as the OS notification `identifier` (ADR 0020 Part 4).

## Part 6 — Per-target limit (added at acceptance)

- At most **5 live reminders per target** (per `item_id`, or per `stay_id` across both anchors).
- Enforced **only on the device**: the reminder editor hides/disables "add" at 5 and the
  `createReminder` operation refuses a sixth (counting visible, non-deleted reminders of the target).
- **The server accepts more.** No CHECK, trigger or count in the applier: two offline devices can
  each add reminders to the same target and both pushes must apply (same reasoning as "no UNIQUE"
  in Part 3; a server-side rejection would lose a valid offline edit). After such a merge a target
  may show more than 5; the UI lists them all and only blocks adding new ones until the count is
  below 5 again. Exact duplicates are still collapsed in the desired set (Part 5).

Why this matters: any rule two disconnected devices can each satisfy locally but jointly violate
cannot be a server constraint in an offline-first system without silently rejecting user edits.

## Recommendation

Part 1 A, Part 2 A, tables and rules as above.

## Decision

Accepted by the user on 2026-12-13:

> "offset-only reminders (`offset_minutes`, no absolute date/time mode); targets item_id / stay_id
>
> - anchor as you proposed. New: max 5 live reminders per target, enforced in the device
>   UI/operations only (not a server CHECK/count, since two offline devices can both add; document
>   that the server accepts more)."

- Target: Part 1 option A (exclusive arc `item_id` / `stay_id` + `anchor`); no `target_type`.
- Timing: Part 2 option A, offset only; no `absolute_local` / `absolute_tz` columns.
- Tables, sync registry, cascades, fire-time rules and keys as in Parts 3–5.
- Per-target limit: Part 6 (device-only, max 5).

## Consequences

- New sync entity `reminders` (API applier, cascades in itinerary/stays/trips appliers, device
  mapping, conflict labels). Migration 0006 (server) and SQLite V7 (device), both additive.
- `travel-domain` skill "Reminder" section and `notifications-reminders` skill (target shape,
  OS-authoritative reconcile) to be updated in the same change once accepted.
- Deferred: absolute-time reminders, arrival anchor for transport, reminders on places/days.
