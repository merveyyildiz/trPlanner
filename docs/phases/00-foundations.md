# Phase 0 — Foundations & architecture

**Prerequisites:** none.
**Agents:** architect (lead), backend-engineer, mobile-engineer, qa-engineer, reviewer.

## Goal

A working, empty monorepo with tooling, both apps booting, a shared package, local Postgres, CI-able
check commands, and the core architecture decisions accepted. No product features.

## Decisions to make (present to user, record as ADRs)

1. Accept or change ADR 0001 (stack). Pin versions to the current Expo SDK.
2. Date/time library (date-fns+@date-fns/tz vs Luxon) after a short Hermes DST spike.
3. DST gap policy (resolve forward vs reject) — see `datetime-timezones`.
4. Accepted domain schema v1 (from `travel-domain`), as ADR 0002 — tables only, built incrementally in later phases.
5. Sync protocol v1 (from `offline-sync`), as ADR 0003.
6. Mobile test approach for SQLite (in-memory adapter vs mock).
7. Package manager & monorepo layout confirmation (pnpm workspaces; Metro monorepo config).

## In scope

- `git init` (if not already), `.gitignore`, `.editorconfig`, `.nvmrc`/`engines`.
- pnpm workspace: `apps/mobile` (Expo, TypeScript strict, Expo Router, dev-client), `apps/api`
  (Fastify, health endpoint `GET /v1/health`), `packages/shared` (Zod, time module skeleton with
  tests from the DST spike).
- ESLint + Prettier shared config; `tsconfig` base with strict settings; path aliases.
- `docker-compose.yml` for Postgres; Drizzle configured in api with an initial empty migration and
  `user_sync_state`-ready structure _planned_ (not domain tables yet).
- Drizzle expo-sqlite wired in mobile with a bundled migration runner (empty schema + `sync_meta`).
- Root scripts: `typecheck`, `lint`, `format:check`, `test`, `test:api`, `test:mobile`, `check`.
- A minimal CI workflow file (GitHub Actions) running `pnpm check` (if the user wants CI now).
- `.env.example` for api and mobile.
- Mobile app shows a placeholder screen and calls `/v1/health` in dev to prove connectivity.

## Out of scope

Design system, auth, any domain tables or screens, maps, notifications.

## Deliverables

Monorepo skeleton; accepted ADRs 0001–0003 (+ time library ADR); passing `pnpm check`; README
"Getting started" section updated with exact run commands for Windows.

## Exit criteria

- [ ] `pnpm install` + `pnpm check` pass from a clean clone.
- [ ] `docker compose up -d` + `pnpm --filter api dev` → `GET /v1/health` returns 200 with DB ping.
- [ ] Android dev build runs on emulator/device and displays the placeholder + health result.
- [ ] Time module spike tests pass under `TZ=America/Los_Angeles`, including a DST gap and a
      cross-zone conversion.
- [ ] `packages/shared` is importable from both apps (proved by a shared constant/type in use).
- [ ] ADRs accepted by the user are marked Accepted with the user's decision quoted.
- [ ] No runtime AI dependencies (`reviewer` grep).
