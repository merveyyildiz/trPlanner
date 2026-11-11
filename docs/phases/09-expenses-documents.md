# Phase 9 — Expenses & travel documents (post-MVP)

**Prerequisites:** Phase 8 complete **and** explicit user decision to build post-MVP features before
release (the user may choose to run Phase 10 first and ship the MVP).
**Agents:** architect (lead: file storage ADR), product-ux, backend-engineer, mobile-engineer, qa-engineer, reviewer.
**Skills:** travel-domain, database-conventions, offline-sync, api-design.

## Goal

Track spending against a trip budget, and keep travel documents available offline.

## Decisions to make

1. Split into 9a (expenses) and 9b (documents)? Recommended: yes, run as two passes.
2. Multi-currency handling: user-entered rates vs a currency API (an API is a runtime dependency —
   allowed, it's not AI, but needs an ADR on cost/offline behaviour).
3. Document storage: S3-compatible object storage with presigned uploads; on-device cache via
   `expo-file-system`; size limits; which file types; offline availability (download on demand vs
   pin for offline).
4. Document sync model: metadata through sync engine, binary through separate upload/download queue.

## In scope (9a — expenses)

`expenses` table, trip budget fields, expense CRUD offline, daily and total summaries per currency,
category breakdown, tests (money in minor units, currency rounding).

## In scope (9b — documents)

`documents` table (metadata), upload/download queue with retry, presigned URL endpoints, viewer
(PDF/image), link documents to items/transport/stays, offline pinning, storage quota handling, tests.

## Out of scope

Receipt OCR or any AI parsing (prohibited), bank integrations, sharing documents with others.

## Exit criteria

- [ ] Expenses work offline and sync; totals correct per currency (tests).
- [ ] Documents uploaded on Wi-Fi are viewable in airplane mode once pinned.
- [ ] Upload interrupted mid-way resumes or retries without duplicates.
- [ ] Documents only accessible by owner (presigned URLs scoped + short-lived; tests).
- [ ] `pnpm check` passes; reviewer APPROVE.
