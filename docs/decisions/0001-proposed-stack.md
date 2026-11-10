# ADR 0001 — Technology stack

- **Status:** Proposed — awaiting user approval in Phase 0
- **Date:** 2026-11-10
- **Deciders:** user (final), architect agent (proposal)

Fixed by the brief: React Native + Expo + TypeScript, TypeScript REST API, PostgreSQL, SQLite,
offline-first, no runtime AI. Everything below is a recommendation with the trade-off spelled out.
Versions are pinned in Phase 0 against the then-current Expo SDK; verify compatibility then.

## Summary

| Area | Recommendation | Main alternative | Why the recommendation |
|---|---|---|---|
| Repo | pnpm workspaces monorepo (`apps/mobile`, `apps/api`, `packages/shared`) | Two separate repos | Shared Zod contracts and domain logic without publishing packages. No Turborepo/Nx until build times demand it. |
| Backend framework | **Fastify** + `fastify-type-provider-zod` | NestJS; Hono; Express | Fast, typed, plugin model fits a modular monolith without NestJS's DI/decorator ceremony. Express lacks typing and async error handling. Hono is also a fine choice; Fastify has the more mature plugin ecosystem (rate-limit, swagger, helmet). |
| ORM | **Drizzle ORM** + drizzle-kit migrations | Prisma; Kysely | Drizzle supports **both** PostgreSQL and `expo-sqlite` — one schema style and one query API on both sides, plus `useLiveQuery` for reactive SQLite reads. Prisma has no first-class expo-sqlite story and a heavier runtime. Kysely is excellent but leaves migrations/schema to you. |
| Validation | **Zod** in `packages/shared` | Valibot | One schema validates API input, types responses, and drives forms. |
| Auth | **Self-hosted in the API**: email + password, Argon2id (`@node-rs/argon2`), short-lived JWT access token + rotating opaque refresh token (hashed in DB), tokens in `expo-secure-store` | Better Auth (library, Drizzle adapter, Expo plugin); hosted auth (Clerk, Supabase Auth) | Small, fully understood, works offline naturally (a stored session just isn't refreshed while offline). Good learning value. Better Auth is a reasonable swap if we'd rather not own token logic — decide in Phase 2. Hosted auth adds a vendor and cost for little gain here. |
| Password reset email | Transactional email provider via SMTP interface (e.g. Resend/Postmark), console transport in dev | — | Provider chosen in Phase 2; behind a tiny `Mailer` interface. |
| Mobile navigation | **Expo Router** (typed routes) | React Navigation directly | Expo Router *is* React Navigation with file-based routes and deep links for free. |
| Local DB | **expo-sqlite** + Drizzle (`drizzle-orm/expo-sqlite`), bundled migrations | WatermelonDB; op-sqlite | expo-sqlite is first-party and maintained with the SDK. WatermelonDB brings its own sync protocol and model layer we'd fight. |
| State | UI reads SQLite via **live queries**; **Zustand** only for ephemeral UI state; **TanStack Query** only for online-only requests (place search) | Redux Toolkit; TanStack Query for everything | In offline-first, SQLite *is* the client state. Putting trip data in a query cache would create a second source of truth. |
| Forms | **react-hook-form** + Zod resolver | Formik | Uncontrolled inputs, good RN performance, Zod reuse. |
| Sync | **Custom outbox + versioned push/pull** (see `offline-sync` skill) | PowerSync / ElectricSQL / Replicache | Our data is per-user and small; a custom protocol is ~a few hundred lines, fully testable, no vendor. Sync-as-a-service products are strong but add infra, cost and a model we'd have to adapt to. Re-evaluate if collaboration (shared trips) is ever added. |
| IDs | UUIDv7 (client-generated) | Server serial IDs | Required to create records offline; v7 is time-ordered (index friendly). Needs `crypto.getRandomValues` (`expo-crypto`). |
| Ordering | Fractional index string keys (`fractional-indexing`) | Integer positions | Reorder touches one row instead of renumbering a day → far fewer sync conflicts. |
| Dates/time | `date-fns` v4 + `@date-fns/tz` (or Luxon) on top of Hermes `Intl` | Temporal polyfill; Moment | Lightweight, tree-shakable, IANA-tz aware. Temporal is the future but its polyfill is heavy today; revisit when Hermes ships Temporal. Final pick in Phase 0 after a quick DST spike. |
| Maps | **react-native-maps** (Apple Maps on iOS, Google Maps on Android) | MapLibre RN; Mapbox | Mature, Expo config plugin, lowest friction. Offline tiles are out of scope for v1; if they become a requirement, MapLibre is the migration path (ADR at that time). |
| Place search | **Backend proxy** to a places provider (Google Places, Mapbox Search, or Foursquare — decide in Phase 6 on cost/terms) | Calling provider from device | Keeps keys server-side, lets us swap providers and cache. Note: OSM Nominatim's usage policy forbids autocomplete-style use. |
| Notifications | **expo-notifications local scheduled notifications**, reconciled from reminder records | Server push (APNs/FCM) | Reminders must fire offline; local scheduling does. Push is not needed for a single-user planner. |
| Lists & gestures | FlashList, react-native-reanimated, react-native-gesture-handler, @gorhom/bottom-sheet; drag-reorder library chosen in Phase 5 spike | — | Standard, performant, Expo-supported. |
| Testing | Vitest (shared, api); Testcontainers or docker-compose Postgres for API integration; jest-expo + React Native Testing Library (mobile); **Maestro** for E2E | Detox | Maestro is YAML-driven, far less flaky/setup-heavy than Detox, works with Expo dev builds. |
| Build/release | Expo dev builds (`expo-dev-client`) + **EAS Build/Submit** | Expo Go only | Maps keys, notifications and native modules need dev builds. On Windows, iOS builds require EAS (cloud) or a Mac. |
| API hosting / DB (later) | Any Node host + managed Postgres (decided in Phase 10) | — | Not needed until release. Local dev uses Docker Postgres. |
| Logging | Fastify's built-in pino, redacting auth headers | — | Already there. |

## Key cross-cutting decisions in this proposal

1. **Write path:** the mobile app writes domain data **only through `POST /v1/sync/push`**; reads
   come through `GET /v1/sync/pull`. Both call the same module services as the REST resource
   endpoints (`GET /v1/trips/...`), so business rules live in one place. REST resource endpoints
   exist for auth, search, and reading — and are where a future web client would plug in.
2. **Every syncable row carries `user_id`** (denormalised onto child tables) to make ownership
   checks and pull queries trivial and index-friendly.
3. **Wall-clock event times** are stored as local datetime + IANA zone, not as UTC instants.

## Consequences

- We own the sync protocol: it must be thoroughly tested (Phase 3–4 exit criteria reflect this).
- Single ORM across server and device reduces cognitive load but means local schema changes need
  bundled migrations shipped with app updates.
- Dev builds are mandatory early; Expo Go is not enough.
