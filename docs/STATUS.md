# Project status

> Updated by the assistant at each phase step boundary (see `phase-workflow` skill).
> The user's approval moves the pointer to the next phase — never the assistant on its own.

## Current phase

**Phase 7 — Transportation, accommodation, food & notes** · state: `not started`. Phase 6 (Places & daily map) is **postponed** by user decision 2026-11-20: do Phases 7 and 8 first, then return to Phase 6. Run `/phase-7-bookings-notes` when ready.

States: `not started` → `planning` → `approved` → `implementing` → `verifying` → `complete`

## Phases

| #   | Phase                                                 | Spec                                                     | State                 |
| --- | ----------------------------------------------------- | -------------------------------------------------------- | --------------------- |
| —   | Development infrastructure (agents, skills, commands) | —                                                        | complete (2026-11-10) |
| 0   | Foundations & architecture                            | [00-foundations](phases/00-foundations.md)               | complete (2026-11-11) |
| 1   | Design system & app shell                             | [01-design-system](phases/01-design-system.md)           | complete (2026-11-11) |
| 2   | Authentication                                        | [02-auth](phases/02-auth.md)                             | complete (2026-11-12) |
| 3   | Trips, destinations & days (local-first, basic sync)  | [03-trips](phases/03-trips.md)                           | complete (2026-11-18) |
| 4   | Sync robustness & conflicts                           | [04-sync-engine](phases/04-sync-engine.md)               | complete (2026-11-18) |
| 5   | Daily itinerary & timeline                            | [05-itinerary-timeline](phases/05-itinerary-timeline.md) | complete (2026-11-20) |
| 6   | Places & daily map                                    | [06-places-maps](phases/06-places-maps.md)               | postponed (after 8)   |
| 7   | Transportation, accommodation, food & notes           | [07-bookings-notes](phases/07-bookings-notes.md)         | not started           |
| 8   | Notifications & reminders                             | [08-reminders](phases/08-reminders.md)                   | not started           |
| 9   | Expenses & documents (post-MVP)                       | [09-expenses-documents](phases/09-expenses-documents.md) | not started           |
| 10  | Final QA & release                                    | [10-release](phases/10-release.md)                       | not started           |

## In progress

_Notes to resume an interrupted phase: current step, what's done, what's next._

No phase in progress. Phase order is now 5 → 7 → 8 → 6 (user decision 2026-11-20). Phase 6 planning is DONE and kept ready: UX spec `docs/design/screens/day-map.md`, ADR 0014 (Geoapify), ADR 0015 (places schema), layout B (map/list toggle), test path (Expo Go tunnel + one EAS cloud build) — only the plan approval, new deps (react-native-maps, expo-location, @tanstack/react-query) and a Geoapify API key from the user are missing. When resuming Phase 6, re-run `/phase-6-places-maps` and re-check the plan against whatever Phases 7-8 added.

Carry-overs that now move to the start of Phase 7: **Maestro setup** (new dev dependency, needed for Phase 7 journey 4 and Phase 8 journey 5) + the Phase 5 journey 2; device drag-perf + TalkBack/VoiceOver run (needs an Android build). Phase 5 closed 2026-11-20 (commit 55d1da8, not pushed).

Phase 6 items that Phase 7 cannot do and that move to Phase 6: linking a meal to a place, and notes at the `place` level (Phase 7 builds notes for trip/day/item/transport/stay only).

## Approvals log

| Date       | Phase | Approved                                                                                                                                                                                                                                                                               |
| ---------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-11 | 0     | Plan approved. Decisions: ADR 0001 stack (Expo SDK 58, Fastify 5, Zod 4, Drizzle 0.45), date-fns v4 + @date-fns/tz, DST gap resolve-forward, schema v1, sync v1, better-sqlite3 test, pnpm workspaces                                                                                  |
| 2026-11-11 | 1     | Plan approved. Decisions: Warm Earth design direction (Outfit+Inter, terracotta accent), Lucide Icons, bottom tabs + stack navigation                                                                                                                                                  |
| 2026-11-12 | 2     | Plan approved. Decisions: ADR 0005 — self-hosted auth, Argon2id, JWT+rotating refresh, 6-digit reset code, Resend (console in dev), cached offline sessions                                                                                                                            |
| 2026-11-12 | 3     | Decisions: ADR 0006 manual PRAGMA user_version, ADR 0007 fractional-indexing, custom TZ picker. Plan approved.                                                                                                                                                                         |
| 2026-11-18 | 4     | Decisions: ADR 0008 conflict UX (banner+sheet), ADR 0009 tombstone 90-day retention, ADR 0010 outbox coalescing at write. Plan approved.                                                                                                                                               |
| 2026-11-20 | 6     | Phase 6 planning decisions recorded (ADR 0014 Geoapify, ADR 0015 places schema, layout B toggle, Expo Go tunnel + one EAS build). Phase 6 itself postponed until after Phase 8; Phase 7 prerequisite changed to "Phase 5 complete"; Maestro moved to Phase 7.                          |
| 2026-11-20 | 5     | Completion approved with 3 exit criteria deferred: device drag perf (≥55 fps), TalkBack/VoiceOver pass, E2E journey 2. Maestro to be added in Phase 6.                                                                                                                                 |
| 2026-11-19 | 5     | Decisions: ADR 0011 drag spike (A else C), ADR 0012 itinerary schema (migrate old items; tz/ideas/day-removal rules), ADR 0013 timezone from destination city (no tz input), UX #2-#4 option A. Deps: expo-haptics, expo-clipboard, reorderable-list (if spike passes). Plan approved. |

## Decisions

| ADR                                                      | Title                          | Status                          |
| -------------------------------------------------------- | ------------------------------ | ------------------------------- |
| [0001](decisions/0001-proposed-stack.md)                 | Technology stack               | Accepted                        |
| [0002](decisions/0002-domain-schema-v1.md)               | Domain schema v1               | Accepted                        |
| [0003](decisions/0003-sync-protocol-v1.md)               | Sync protocol v1               | Accepted                        |
| [0004](decisions/0004-date-library-dst.md)               | Date library + DST policy      | Accepted                        |
| [0005](decisions/0005-auth-strategy.md)                  | Auth strategy                  | Accepted                        |
| [0006](decisions/0006-sqlite-migration-strategy.md)      | SQLite migration strategy      | Accepted                        |
| [0007](decisions/0007-fractional-index-library.md)       | Fractional index library       | Accepted                        |
| [0008](decisions/0008-conflict-ux.md)                    | Conflict resolution UX         | Accepted                        |
| [0009](decisions/0009-tombstone-retention.md)            | Tombstone retention            | Accepted                        |
| [0010](decisions/0010-outbox-coalescing.md)              | Outbox coalescing              | Accepted                        |
| [0011](decisions/0011-drag-and-drop-library.md)          | Drag-and-drop reorder          | Accepted (device perf deferred) |
| [0012](decisions/0012-itinerary-items-schema.md)         | Itinerary items schema         | Accepted                        |
| [0013](decisions/0013-timezone-from-destination-city.md) | Timezone from destination city | Accepted                        |
| [0014](decisions/0014-places-search-provider.md)         | Places search provider         | Accepted                        |
| [0015](decisions/0015-places-schema.md)                  | Places schema                  | Accepted                        |

## Deferred

- GitHub Actions CI: Phase 0 spec'te opsiyonel, henüz eklenmedi.
- `formatCost` TL varsayımı: currency null olduğunda sembol gösterilmemeli.
- Sheet, Skeleton, Screen component testleri: Reanimated native internals Jest altında çalışmıyor; device/Maestro test gerekli.
- Android back button ile bottom sheet kapanması: device'da doğrulanmalı.
- TextField ref forwarding: auth screens can't chain focus on "Next" keyboard button (returnKeyType set but no ref forwarding in TextField).
- Auth screen component tests: loading/error/empty states untested in Jest (need device/Maestro for full coverage).
- token-store.ts and AuthProvider.tsx unit tests: secure-store behavior, web fallback, session restore untested.
- **E2E (Maestro) — add at the start of Phase 7 (user decision 2026-11-20; was Phase 6, which is postponed):** Phase 5 exit criterion "E2E journey 2" (open trip → day → add item → reorder → move to another day → offline edit) deferred. Set up Maestro (`apps/mobile/.maestro/`) and add journey 2 in Phase 7; also covers conflict UI, sheets, auth states. New dev dependency — mention it in the Phase 7 plan.
- **Screen reader (Phase 5 exit criterion, deferred 2026-11-20):** move actions verified by component tests only; manual TalkBack/VoiceOver pass pending. Do it together with the device drag-perf run.
- Phase 5 spec deviations: no `Geri al` after delete (no undelete operation; delete asks for confirmation), day-title edit menu not built, "Ekle" opens full form (no quick-add sheet), detail sheet uses content height (no 60/92% snaps), no "Henüz eşitlenmedi" line or conflict banner in the item sheet, DST notice shown on moves only (not in the form), activity badge colour still gold (spec open question #4).
- Move undo restores the old slot only if both old neighbours still exist; otherwise the placement rule decides.
- Conflict resolution UI device test: ConflictListSheet/ConflictDetailSheet not tested on real device; Maestro E2E needed.
- Server restore endpoint: delete-vs-edit "restore with my edits" currently re-queues as create; a dedicated un-delete endpoint would be cleaner.
- Tombstone purge cron job: documented in ADR 0009 (90-day retention) but not implemented; needed before prod.
- **Drag perf on device (Phase 5 exit criterion, deferred by user 2026-11-20):** ADR 0011 option A verified on web only. Run `docs/spikes/drag-spike.md` on an Android build in Phase 7 (EAS cloud build is the plan from the Phase 6 discussion; needs Android Studio/SDK; Wi-Fi network is "Public" so Expo Go could not connect). Then delete `app/drag-spike.tsx` + `src/features/dev/drag-spike/`.
- `@trplanner/shared` root does not export `addDays`/`time/` helpers; SQLite V4 migration uses a local calendar-day helper.
- New trip days get `destination_id = NULL`, so a "Gün 3 · Roma" label is not wired (not in Phase 5 plan).
- Changing a trip's city updates `primary_timezone` and the first destination but not existing days' timezones (by design for now; revisit with multi-destination trips).

## Known issues

- Docker Desktop çalışıyor olmalı. `docker compose up -d` → Postgres başlatır. Çalışmıyorsa API health endpoint 503 döner (degraded).
- Jest mocks: Reanimated ve lucide-react-native hand-mocked (jest.setup.js). Animasyonlar test edilmiyor, sadece a11y ve state kontrolleri.
- react-native-worklets eklendi (Reanimated 4 hard peer dependency) — ADR'de listelenmemiş ama zorunlu.
- **Fixed 2026-11-20:** API tests used the dev DB and wiped all rows each run (this deleted the user's local account and trips). Tests now use `trplanner_test` with a `_test` name guard. The local dev DB currently holds only test users; the user must register again locally.
- `qa-phase5@example.com` was a temporary QA account; it was removed by the old wipe and no longer exists.
