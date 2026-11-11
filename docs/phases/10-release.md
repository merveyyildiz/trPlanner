# Phase 10 — Final QA & release preparation

**Prerequisites:** Phase 8 complete (Phase 9 optional).
**Agents:** qa-engineer (lead), reviewer, architect (hosting ADR), mobile-engineer, backend-engineer, product-ux.
**Skills:** testing-strategy, mobile-ui-craft, expo-react-native, api-design.

## Goal

A releasable app: hardened, audited, deployable backend, store-ready builds.

## Decisions to make

1. Backend hosting + managed Postgres + backups (ADR).
2. Crash/error reporting (e.g. Sentry) — allowed (not AI), but privacy review needed.
3. Store release scope: internal testing / TestFlight first.
4. Optional: marketing landing page for the app — this is where `taste-skill` and `scroll-craft`
   apply in full (see `docs/design/external-skills.md`).

## In scope

- Full regression: all E2E journeys on Android device + iOS (EAS build), timezone matrix with device
  TZ changed, offline matrix, upgrade test (install previous build with data → upgrade → local
  migrations OK, outbox preserved).
- Accessibility audit (VoiceOver + TalkBack pass over every flow) and fixes.
- Performance pass: startup time, timeline with 50+ items, trip with 60 days, memory on map.
- Security review: full `reviewer` security pass + `/security-review`, dependency audit, secrets
  scan, rate limits, CORS, headers.
- Account deletion (store requirement) with data deletion on server.
- Privacy policy notes (data collected, no AI processing), app icons, splash, store metadata.
- EAS build profiles (development / preview / production), `eas.json`, env management, versioning.
- Backend deployment config, migrations on deploy, health checks, backups.

## Out of scope

New features.

## Exit criteria

- [ ] All E2E journeys pass on both platforms; regression report attached.
- [ ] No BLOCKING reviewer/security findings open.
- [ ] Upgrade-with-pending-outbox test passes.
- [ ] Account deletion works end-to-end.
- [ ] Production builds created via EAS; backend deployed to staging with migrations applied.
- [ ] User approves release checklist.
