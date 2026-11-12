# ADR 0006 — SQLite migration strategy (mobile)

- **Status:** Accepted
- **Date:** 2026-11-12
- **Phase:** 3 — Trips, destinations & days

## Context

Phase 3 introduces the first domain tables in SQLite (trips, destinations, trip_days, outbox,
sync_meta). The app needs a strategy for creating and evolving these tables on the device.
expo-sqlite is already installed. Drizzle ORM is already a dependency.

Two viable approaches exist for managing SQLite schema on the device.

## Options

### Option A — Manual migration with `PRAGMA user_version`

- How: Use the `onInit` callback in `SQLiteProvider`. Check `PRAGMA user_version`, run DDL
  statements in a transaction for each version step, bump the pragma at the end. No extra
  dependencies.
- Pros: Zero new dependencies; full control over each migration step; matches the expo-sqlite
  skill's recommended pattern; works on web; easy to reason about.
- Cons: Must write raw DDL strings for each migration (no generation from schema). Adds
  maintenance when schema evolves, but the number of tables is small.
- Cost: Low complexity, no dependencies.

### Option B — Drizzle Kit migrations with `useMigrations`

- How: Define a Drizzle SQLite schema (`drizzle-orm/sqlite-core`), run `drizzle-kit generate`
  with `driver: 'expo'`, bundle `.sql` files via `babel-plugin-inline-import`, and apply at
  runtime with `useMigrations` hook.
- Pros: Schema defined once in TypeScript; Drizzle generates DDL; type-safe queries via
  Drizzle's query builder.
- Cons: Requires `babel-plugin-inline-import` + Metro sourceExts change (`.sql`); generated
  migrations are opaque SQL strings that still need review; the `useMigrations` hook is a React
  hook (awkward if we need migrations before React renders); the expo driver for Drizzle Kit is
  experimental; adds coupling between build tooling and runtime.
- Cost: Medium complexity, 1 new dev dependency (`babel-plugin-inline-import`), build config
  changes.

## Recommendation

**Option A — Manual migration with `PRAGMA user_version`.** The number of tables in the app is
small (under 15 even at full scope). Writing DDL by hand is straightforward and avoids the build
pipeline changes and experimental driver. We still use Drizzle ORM on the server (PostgreSQL),
but on the client we use expo-sqlite's raw API for queries. This keeps the mobile side simple
and avoids a second Drizzle schema definition that must stay in sync with the server schema.

If the table count grows significantly or migrations become error-prone, we can revisit and adopt
Drizzle Kit for SQLite in a future phase.

## Decision

**Option A — Manual migration with `PRAGMA user_version`.** Approved by user 2026-11-12.

## Consequences

- SQLite DDL is hand-written in the `onInit` function, versioned by `PRAGMA user_version`.
- Queries on the mobile side use expo-sqlite's async API directly (no Drizzle query builder).
- No new build dependencies for this decision.
- The server continues to use Drizzle ORM + drizzle-kit for PostgreSQL migrations.
