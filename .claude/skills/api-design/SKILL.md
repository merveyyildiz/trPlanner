---
name: api-design
description: REST API conventions for the trPlanner Fastify backend — module structure, URL and method design, Zod contracts in packages/shared, the standard error format, auth (JWT access + rotating refresh), rate limiting, pagination, versioning, logging and config. Use when designing or implementing any endpoint, contract, auth flow or backend module.
---

# API design (Fastify, modular monolith)

## Module layout

```
apps/api/src/
  app.ts                 build Fastify instance (plugins, error handler) — no listen()
  server.ts              listen(); used only at runtime
  config.ts              env vars parsed with Zod; crash on invalid config
  db/                    drizzle client, migrations runner
  plugins/               auth (verify JWT → request.user), rate-limit, error handler
  modules/
    auth/   trips/   days/   items/   places/   transport/   stays/   notes/   reminders/   sync/
      routes.ts          HTTP: schemas, status codes, calls service
      service.ts         business rules, transactions, ownership
      repository.ts      Drizzle queries (userId first param)
      schema.ts          Drizzle tables for this module
```

`app.ts` exporting a buildable app lets tests use `app.inject()` without a port.

## Contracts

- All request/response schemas in `packages/shared/src/contracts/<module>.ts` as Zod; types via
  `z.infer`. Fastify uses them through `fastify-type-provider-zod`.
- Response DTOs are explicit; never return DB rows directly (no leaking `user_id`, hashes, etc.).
- Dates in JSON: calendar dates `YYYY-MM-DD`, local times `YYYY-MM-DDTHH:mm` + `tz`, instants ISO
  UTC with `Z`.

## URLs and methods

- Prefix `/v1`. Plural nouns, nested at most one level for ownership clarity:
  `GET /v1/trips`, `GET /v1/trips/:tripId`, `GET /v1/trips/:tripId/days`.
- Domain writes from the mobile app go through `POST /v1/sync/push` (see `offline-sync`). Read
  endpoints and any non-sync resources use regular REST semantics:
  `GET` read · `POST` create · `PATCH` partial update · `DELETE` delete (soft).
- Non-CRUD actions: `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/logout`,
  `POST /v1/auth/password-reset/request`, `POST /v1/auth/password-reset/confirm`,
  `GET /v1/places/search?q=&near=`.
- Status codes: 200, 201 (created), 204 (no body), 400 (validation), 401 (unauthenticated),
  404 (not found / not yours), 409 (version conflict on REST writes), 422 (domain rule violated),
  429 (rate limit), 500.

## Error format (one shape everywhere)

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Human readable",
    "details": [{ "path": "endDate", "issue": "must be on or after startDate" }],
    "requestId": "..."
  }
}
```

- `code` is a stable SCREAMING_SNAKE string the app can switch on. Define them in
  `packages/shared/src/contracts/errors.ts`.
- A central Fastify error handler maps Zod errors, domain errors (`DomainError` class with code +
  status) and unknown errors (logged, returned as `INTERNAL` without details).

## Auth

- Login → `{ accessToken (JWT, ~15 min), refreshToken (opaque random 256-bit), user }`.
- Refresh tokens stored **hashed** (SHA-256) with `family_id`, `expires_at`, `revoked_at`.
  Rotation: each refresh revokes the old token and issues a new one; reuse of a revoked token
  revokes the whole family (theft detection).
- Logout revokes the current refresh token.
- Password reset: random token, stored hashed, 30–60 min expiry, single use; request endpoint
  always returns 202 regardless of whether the email exists; confirm revokes all refresh tokens.
- Argon2id parameters per OWASP current recommendation; verify at implementation time.
- Rate limit `/auth/*` (e.g. 5/min per IP+email for login).
- `request.user.id` is the **only** source of `userId` for queries.

## Pagination

List endpoints that can grow: cursor-based (`?cursor=&limit=`) returning `{ items, nextCursor }`.

## Config & logging

- All env vars validated in `config.ts`. `.env.example` lists every variable with a comment.
- Logger redacts `authorization`, `cookie`, `password`, `token`, `refreshToken`.
- Every response carries `x-request-id`.

## Third-party proxies (place search)

- Provider behind an interface (`PlaceSearchProvider`) so it can be swapped.
- Server-side key, per-user rate limit, short TTL cache, map provider results to our `PlaceSearchResult`
  contract. Respect provider terms (attribution, caching limits) — check them in the ADR.

## Testing (see `testing-strategy`)

Each endpoint: happy path, validation error, 401 without token, 404 for another user's resource.
