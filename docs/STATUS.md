# Project status

> Updated by the assistant at each phase step boundary (see `phase-workflow` skill).
> The user's approval moves the pointer to the next phase — never the assistant on its own.

## Current phase

**Phase 4 — Sync robustness & conflict handling** · state: `complete`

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
| 5   | Daily itinerary & timeline                            | [05-itinerary-timeline](phases/05-itinerary-timeline.md) | not started           |
| 6   | Places & daily map                                    | [06-places-maps](phases/06-places-maps.md)               | not started           |
| 7   | Transportation, accommodation, food & notes           | [07-bookings-notes](phases/07-bookings-notes.md)         | not started           |
| 8   | Notifications & reminders                             | [08-reminders](phases/08-reminders.md)                   | not started           |
| 9   | Expenses & documents (post-MVP)                       | [09-expenses-documents](phases/09-expenses-documents.md) | not started           |
| 10  | Final QA & release                                    | [10-release](phases/10-release.md)                       | not started           |

## In progress

_Notes to resume an interrupted phase: current step, what's done, what's next._

Phase 4 complete (2026-11-18). All 10 steps implemented, reviewer approved, 267 tests pass.

## Approvals log

| Date       | Phase | Approved                                                                                                                                                                                              |
| ---------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-11 | 0     | Plan approved. Decisions: ADR 0001 stack (Expo SDK 58, Fastify 5, Zod 4, Drizzle 0.45), date-fns v4 + @date-fns/tz, DST gap resolve-forward, schema v1, sync v1, better-sqlite3 test, pnpm workspaces |
| 2026-11-11 | 1     | Plan approved. Decisions: Warm Earth design direction (Outfit+Inter, terracotta accent), Lucide Icons, bottom tabs + stack navigation                                                                 |
| 2026-11-12 | 2     | Plan approved. Decisions: ADR 0005 — self-hosted auth, Argon2id, JWT+rotating refresh, 6-digit reset code, Resend (console in dev), cached offline sessions                                           |
| 2026-11-12 | 3     | Decisions: ADR 0006 manual PRAGMA user_version, ADR 0007 fractional-indexing, custom TZ picker. Plan approved.                                                                                        |
| 2026-11-18 | 4     | Decisions: ADR 0008 conflict UX (banner+sheet), ADR 0009 tombstone 90-day retention, ADR 0010 outbox coalescing at write. Plan approved.                                                              |

## Decisions

| ADR                                                 | Title                     | Status   |
| --------------------------------------------------- | ------------------------- | -------- |
| [0001](decisions/0001-proposed-stack.md)            | Technology stack          | Accepted |
| [0002](decisions/0002-domain-schema-v1.md)          | Domain schema v1          | Accepted |
| [0003](decisions/0003-sync-protocol-v1.md)          | Sync protocol v1          | Accepted |
| [0004](decisions/0004-date-library-dst.md)          | Date library + DST policy | Accepted |
| [0005](decisions/0005-auth-strategy.md)             | Auth strategy             | Accepted |
| [0006](decisions/0006-sqlite-migration-strategy.md) | SQLite migration strategy | Accepted |
| [0007](decisions/0007-fractional-index-library.md)  | Fractional index library  | Accepted |
| [0008](decisions/0008-conflict-ux.md)               | Conflict resolution UX    | Accepted |
| [0009](decisions/0009-tombstone-retention.md)       | Tombstone retention       | Accepted |
| [0010](decisions/0010-outbox-coalescing.md)         | Outbox coalescing         | Accepted |

## Deferred

- GitHub Actions CI: Phase 0 spec'te opsiyonel, henüz eklenmedi.
- Items local-only (Phase 3 scope dışı, Phase 5'te sync eklenecek): items tablosu ve timeline UI eklendi ama outbox/sync yok — cihaz kaybında veri kaybolur. Kullanıcıya "sync edilmiyor" uyarısı Phase 5'te eklenecek.
- Hardcoded hex renkler `[dayId].tsx`'de: tema token'larına taşınmalı (dark mode uyumsuz). Phase 5 timeline refactor'unda düzeltilecek.
- `[dayId].tsx` sil butonunun dokunma alanı 30pt (44pt olmalı): a11y fix gerekli.
- `formatCost` TL varsayımı: currency null olduğunda sembol gösterilmemeli.
- Sheet, Skeleton, Screen component testleri: Reanimated native internals Jest altında çalışmıyor; device/Maestro test gerekli.
- Android back button ile bottom sheet kapanması: device'da doğrulanmalı.
- TextField ref forwarding: auth screens can't chain focus on "Next" keyboard button (returnKeyType set but no ref forwarding in TextField).
- Auth screen component tests: loading/error/empty states untested in Jest (need device/Maestro for full coverage).
- token-store.ts and AuthProvider.tsx unit tests: secure-store behavior, web fallback, session restore untested.
- Test DB isolation: API integration tests delete all rows in beforeEach; a separate test DB would be safer.
- Conflict resolution UI device test: ConflictListSheet/ConflictDetailSheet not tested on real device; Maestro E2E needed.
- Server restore endpoint: delete-vs-edit "restore with my edits" currently re-queues as create; a dedicated un-delete endpoint would be cleaner.
- Tombstone purge cron job: documented in ADR 0009 (90-day retention) but not implemented; needed before prod.

## Known issues

- Docker Desktop çalışıyor olmalı. `docker compose up -d` → Postgres başlatır. Çalışmıyorsa API health endpoint 503 döner (degraded).
- Jest mocks: Reanimated ve lucide-react-native hand-mocked (jest.setup.js). Animasyonlar test edilmiyor, sadece a11y ve state kontrolleri.
- react-native-worklets eklendi (Reanimated 4 hard peer dependency) — ADR'de listelenmemiş ama zorunlu.
