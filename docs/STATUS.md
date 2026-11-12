# Project status

> Updated by the assistant at each phase step boundary (see `phase-workflow` skill).
> The user's approval moves the pointer to the next phase — never the assistant on its own.

## Current phase

**Phase 1 — Design system & app shell** · state: `complete`

States: `not started` → `planning` → `approved` → `implementing` → `verifying` → `complete`

## Phases

| #   | Phase                                                 | Spec                                                     | State                 |
| --- | ----------------------------------------------------- | -------------------------------------------------------- | --------------------- |
| —   | Development infrastructure (agents, skills, commands) | —                                                        | complete (2026-11-10) |
| 0   | Foundations & architecture                            | [00-foundations](phases/00-foundations.md)               | complete (2026-11-11) |
| 1   | Design system & app shell                             | [01-design-system](phases/01-design-system.md)           | complete (2026-11-11) |
| 2   | Authentication                                        | [02-auth](phases/02-auth.md)                             | not started           |
| 3   | Trips, destinations & days (local-first, basic sync)  | [03-trips](phases/03-trips.md)                           | not started           |
| 4   | Sync robustness & conflicts                           | [04-sync-engine](phases/04-sync-engine.md)               | not started           |
| 5   | Daily itinerary & timeline                            | [05-itinerary-timeline](phases/05-itinerary-timeline.md) | not started           |
| 6   | Places & daily map                                    | [06-places-maps](phases/06-places-maps.md)               | not started           |
| 7   | Transportation, accommodation, food & notes           | [07-bookings-notes](phases/07-bookings-notes.md)         | not started           |
| 8   | Notifications & reminders                             | [08-reminders](phases/08-reminders.md)                   | not started           |
| 9   | Expenses & documents (post-MVP)                       | [09-expenses-documents](phases/09-expenses-documents.md) | not started           |
| 10  | Final QA & release                                    | [10-release](phases/10-release.md)                       | not started           |

## In progress

_Notes to resume an interrupted phase: current step, what's done, what's next._

Phase 1 complete. Reviewer APPROVE WITH FINDINGS — 3 SHOULD-FIX fixed, 2 NIT deferred. All checks pass (33 tests).

## Approvals log

| Date       | Phase | Approved                                                                                                                                                                                              |
| ---------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-11 | 0     | Plan approved. Decisions: ADR 0001 stack (Expo SDK 58, Fastify 5, Zod 4, Drizzle 0.45), date-fns v4 + @date-fns/tz, DST gap resolve-forward, schema v1, sync v1, better-sqlite3 test, pnpm workspaces |
| 2026-11-11 | 1     | Plan approved. Decisions: Warm Earth design direction (Outfit+Inter, terracotta accent), Lucide Icons, bottom tabs + stack navigation                                                                 |

## Decisions

| ADR                                        | Title                     | Status   |
| ------------------------------------------ | ------------------------- | -------- |
| [0001](decisions/0001-proposed-stack.md)   | Technology stack          | Accepted |
| [0002](decisions/0002-domain-schema-v1.md) | Domain schema v1          | Accepted |
| [0003](decisions/0003-sync-protocol-v1.md) | Sync protocol v1          | Accepted |
| [0004](decisions/0004-date-library-dst.md) | Date library + DST policy | Accepted |

## Deferred

- GitHub Actions CI: Phase 0 spec'te opsiyonel, henüz eklenmedi.
- Drizzle expo-sqlite migration runner: schema hazır, Phase 3'te domain tabloları ile birlikte kurulacak.
- Sheet, Skeleton, Screen component testleri: Reanimated native internals Jest altında çalışmıyor; device/Maestro test gerekli.
- Android back button ile bottom sheet kapanması: device'da doğrulanmalı.

## Known issues

- Docker Desktop çalışıyor olmalı. `docker compose up -d` → Postgres başlatır. Çalışmıyorsa API health endpoint 503 döner (degraded).
- Jest mocks: Reanimated ve lucide-react-native hand-mocked (jest.setup.js). Animasyonlar test edilmiyor, sadece a11y ve state kontrolleri.
- react-native-worklets eklendi (Reanimated 4 hard peer dependency) — ADR'de listelenmemiş ama zorunlu.
