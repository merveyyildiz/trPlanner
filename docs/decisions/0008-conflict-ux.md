# ADR 0008 — Conflict resolution UX

- **Status:** Accepted
- **Date:** 2026-11-18
- **Phase:** 4 — Sync robustness & conflict handling

## Context

When the sync engine detects a true conflict (both the local device and the server changed the
same field differently), the user must be able to resolve it. Phase 3 marks conflicted outbox
entries with `CONFLICT_MARKER` and blocks them from re-push, but no resolution UI exists yet.

The offline-sync skill requires: per-field "keep mine / keep theirs", delete-vs-edit prompts,
and a non-blocking "Resolve" affordance. The question is where and how this UI lives.

## Options

### Option A — Inline banner + bottom sheet per record

- The existing `SyncIndicator` already shows conflict counts. When `conflictCount > 0`, it
  becomes tappable and opens a list of conflicted records (a bottom sheet or dedicated screen).
- Tapping a record opens a **conflict detail sheet** showing each contested field side by side:
  "Mine" vs "Theirs", with a radio/button per field to pick one.
- The user resolves one record at a time; resolved records are re-queued for push.
- Pros: minimal new navigation; the banner is already in place; per-field choices are clear.
- Cons: if many records conflict at once the list can feel tedious (unlikely for a single-user
  travel app). Requires a new bottom sheet component.
- Cost: one new screen/sheet, one new `conflicts` SQLite table (or extend outbox), moderate UI work.

### Option B — Per-record inline conflict badge on the affected screen

- Each conflicted trip/destination/day shows a small badge on its card or list row.
- Tapping the badge opens the same per-field resolution sheet as Option A.
- No centralized conflict list; the user discovers conflicts by browsing.
- Pros: contextual — the user sees the conflict where the data lives.
- Cons: easy to miss conflicts on records the user doesn't visit; no "resolve all" flow;
  requires touching every list/card component; harder to test comprehensively.
- Cost: scattered UI changes across multiple screens, higher maintenance.

### Option C — Auto-resolve everything, no user UI

- Always pick the server version (or always the local version) for contested fields.
- Pros: zero UI work.
- Cons: violates AGENTS.md rule 4 ("never blindly overwrite") and the offline-sync skill
  ("true conflicts are surfaced to the user, never silently dropped"). Not acceptable.

## Recommendation

**Option A.** It satisfies the spec with the smallest surface area. The SyncIndicator already
tracks `conflictCount`; we add a "Conflicts" sheet behind it and a per-record detail sheet.
Per-record badges (Option B) can be added later for polish but are not needed for Phase 4.

Delete-vs-edit conflicts (remote delete + local edit, or vice versa) get their own prompt in the
same sheet: "This record was deleted on another device. Restore with your edits, or discard?"

## Decision

**Option A — Banner + bottom sheet per record.** SyncIndicator tappable when conflicts exist, opens conflict list sheet, per-record field resolution sheet. Delete-vs-edit gets its own prompt.

## Consequences

- A `conflicts` table in SQLite stores the user's field values (the "mine" side) while the
  row itself holds the server version (the "theirs" side).
- SyncProvider exposes a `conflicts` list and a `resolveConflict` function.
- The conflict sheet is a new component under `src/features/sync/`.
- sort_key conflicts are auto-resolved (last writer wins) per the offline-sync skill.
