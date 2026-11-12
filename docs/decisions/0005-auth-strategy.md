# ADR 0005 — Authentication strategy

- **Status:** Accepted
- **Date:** 2026-11-12
- **Phase:** 2 — Authentication
- **Deciders:** user (final), architect agent (proposal)
- **Decision:** User approved self-hosted auth with email+password, Argon2id hashing,
  JWT access + rotating opaque refresh tokens, Resend for email (console in dev),
  6-digit code password reset, and cached offline sessions.

## Context

Phase 2 adds authentication. The app is a personal single-user planner with offline-first
requirements. Auth must work when the device is offline (cached session), and the password reset
flow must work inside a mobile app without relying on deep links.

ADR 0001 proposed self-hosted auth as the default and named Better Auth as a reasonable
alternative. Four decisions were needed (per the phase spec); all four are recorded here.

## Decision 1 — Self-hosted auth (not Better Auth)

### Option A — Self-hosted email+password

- We build register/login/refresh/logout/reset endpoints in the API module.
- Full control over token lifetimes, rotation logic, offline session rules.
- ~400-600 lines of auth service + token utilities; well-understood pattern.
- Pros: no dependency on a library's auth model or migration path; excellent learning value;
  offline session is just "don't clear the cache"; no extra Expo plugin or middleware magic.
- Cons: we own every security detail (hashing params, token rotation, reuse detection).

### Option B — Better Auth (library)

- Better Auth provides Drizzle adapters and an Expo plugin; handles token rotation internally.
- Pros: less code to write; maintained by a community.
- Cons: adds ~50 KB dependency; its Expo plugin may lag behind SDK updates; offline session
  caching is not a first-class feature so we would patch around it; we lose visibility into
  token rotation and reuse detection internals; migration path unclear if the library is
  abandoned. For a single-user personal app with straightforward auth needs, the abstraction
  cost exceeds the implementation cost.

### Option C — Hosted auth (Clerk, Supabase Auth)

- Pros: zero auth code. Cons: vendor lock-in, recurring cost, network dependency for every
  session check (breaks offline-first), opaque token handling.

**Chosen: Option A.** The auth surface is small (6 endpoints), fully testable, and the
offline session requirement maps naturally to "keep the cached user and refresh later."

## Decision 2 — Token strategy

### Access token

- **JWT, 15-minute expiry**, signed with HS256 (symmetric secret from env).
- Payload: `{ sub: userId, iat, exp }`. No sensitive data in the payload.
- Verified on every authenticated request via a Fastify plugin that decorates `request.user`.

### Refresh token

- **Opaque random token** (32 bytes, base64url-encoded), 30-day expiry.
- Stored **hashed** (SHA-256) in the `refresh_tokens` table alongside `family_id`,
  `expires_at`, `revoked_at`, and `user_id`.
- **Rotation:** every refresh call revokes the used token and issues a new one in the same
  family. If a revoked token is presented (reuse detection), the entire family is revoked
  immediately. This limits the damage window if a refresh token is stolen.
- On logout: the current refresh token is revoked.

**Why this matters:** Refresh rotation with family revocation is the standard defence against
token theft on mobile devices. If an attacker replays a stolen token after the legitimate
client has already used it, the server detects reuse and kills all tokens in that family,
forcing the real user to re-authenticate (a safe fallback).

### Alternatives considered

- **Session-based auth (cookies):** Works well for web, but `expo-secure-store` + Bearer
  tokens are the standard mobile pattern. Cookies add CSRF complexity with no benefit here.
- **Longer-lived access tokens (no refresh):** Simpler, but a stolen access token is valid
  for its full lifetime with no revocation path. 15 minutes limits exposure.

## Decision 3 — Password hashing

**Argon2id via `@node-rs/argon2`** (already in ADR 0001 dependency list).

Parameters follow the OWASP Password Storage Cheat Sheet baseline:

- Memory: 19 MiB (`memoryCost: 19456`)
- Iterations: 2 (`timeCost: 2`)
- Parallelism: 1 (`parallelism: 1`)

Source: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html),
confirmed current as of early 2026 per [Ory's Argon2 parameter guide](https://www.ory.com/choose-recommended-argon2-parameters-password-hashing).

`@node-rs/argon2` is a native binding (Rust via NAPI-RS), fast with no JS polyfill overhead.
It is server-only; the mobile app never hashes passwords locally.

Alternative: `argon2` (npm) — pure C binding, also fine, but `@node-rs/argon2` is already
in ADR 0001 and has simpler cross-platform builds (prebuilt binaries).

## Decision 4 — Password reset flow (6-digit code)

### Option A — 6-digit code (chosen)

- User enters email; API sends a 6-digit numeric code via email; user types it into the app
  along with their new password.
- Code stored **hashed** (SHA-256) in `password_resets` table with 15-minute expiry and
  single-use flag.
- Request endpoint always returns 202 regardless of whether the email exists (prevents
  enumeration).
- Rate-limited: max 3 requests per email per hour; max 5 verify attempts per code.
- On successful reset: all refresh token families for the user are revoked (force re-login
  on all devices).
- Pros: works across devices (user can request on desktop, enter code on phone); no deep
  link or universal links configuration needed; simple to implement.
- Cons: 6 digits = 1M combinations; mitigated by attempt limits and short expiry.

### Option B — Deep link with token

- API sends a URL containing a long random token; tapping it opens the app.
- Pros: no manual code entry. Cons: requires Expo scheme + universal links setup (Apple
  AASA file, Android intent filters, hosting the AASA); breaks if opened on a device without
  the app; harder to test in dev.

**Chosen: Option A.** Simpler, more portable, adequate security with rate limits.

## Decision 5 — Email transport

**Resend** for production email; **console transport** in dev/test.

Both sit behind a `Mailer` interface (`sendPasswordResetCode(email, code)`), so swapping
providers or adding transactional emails later is a one-file change.

Resend is not integrated in Phase 2 — only the console transport is implemented. The Resend
adapter is added when deploying (Phase 10) or when the user requests it.

Alternative: Postmark, AWS SES. All are fine; Resend was chosen for its simple API and
generous free tier. The interface makes it swappable.

## Decision 6 — Offline session behaviour

When the device is offline and the access token has expired:

1. The app reads the cached user profile and auth state from `expo-secure-store`.
2. The app opens normally with full read access to local SQLite data.
3. Writes are queued in the outbox as usual (sync when online).
4. When connectivity returns, the sync engine refreshes the access token silently.
5. If the refresh token has also expired (>30 days offline), the user is prompted to log in.

**Why this matters:** A travel app used abroad with spotty connectivity must never lock the
user out of their own locally-stored trip data just because a 15-minute JWT expired. The
offline session is a UX necessity, not a convenience.

Alternatives: require online auth on every app open (breaks offline-first); cache the access
token with a longer expiry (weaker security). The chosen approach keeps short-lived access
tokens while preserving offline usability.

## Consequences

- Six new API endpoints under `/v1/auth/`. Rate limiting required on all of them.
- Three new database tables: `users`, `refresh_tokens`, `password_resets`.
- Mobile gets `expo-secure-store` dependency, an API client with auto-refresh, auth context
  with cached session, and four auth screens.
- The `Mailer` interface is minimal now but extensible for email verification or trip sharing
  invitations if those are ever added.
- Token rotation logic must be thoroughly tested (integration tests for reuse detection).
- Password reset is console-only in dev; real email sending is deferred to deployment phase.
