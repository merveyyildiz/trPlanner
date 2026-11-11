# Phase 2 — Authentication

**Prerequisites:** Phases 0–1 complete.
**Agents:** architect, backend-engineer, mobile-engineer, product-ux (flows/copy), qa-engineer, reviewer.
**Skills:** api-design, database-conventions, expo-react-native.

## Goal

Secure register, login, logout and password reset, with sessions that survive offline use.

## Decisions to make

1. Confirm self-hosted auth vs Better Auth (ADR 0001 lists trade-offs).
2. Email provider for password reset (and dev console transport).
3. Password reset UX: deep link into the app vs code entry (deep links need scheme/universal
   links config; a 6-digit code is simpler and works across devices).
4. Session behaviour offline: app opens with cached user when access token is expired and there
   is no connectivity (recommended: yes, refresh when online).

## In scope

- DB: `users`, `refresh_tokens`, `password_resets`, `user_sync_state` (created with the user).
- Endpoints: register, login, refresh, logout, me, password-reset request/confirm. Rate limits.
- Shared contracts + error codes.
- Mobile: auth screens (register, login, forgot/reset), form validation (react-hook-form + Zod),
  secure token storage, API client with auto-refresh + single-flight refresh, auth-gated routing,
  logout (warn if outbox has pending changes — the outbox exists from Phase 3; add the hook now).
- Integration tests for all endpoints incl. token rotation reuse detection; mobile tests for forms
  and the API client refresh logic.

## Out of scope

Social login, email verification (defer unless user wants it), account deletion (Phase 10), profile editing.

## Exit criteria

- [ ] Register → login → app home → kill app → reopen offline → still in (cached session).
- [ ] Refresh rotation works; reusing an old refresh token revokes the family (test).
- [ ] Password reset end-to-end in dev (console mail); request endpoint doesn't reveal email existence.
- [ ] Rate limiting on auth endpoints (test).
- [ ] Tokens only in secure-store (reviewer check); no secrets/tokens in logs.
- [ ] All screens: loading/error states, keyboard handling, a11y labels.
- [ ] `pnpm check` passes; reviewer APPROVE.
