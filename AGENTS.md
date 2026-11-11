# AGENTS.md — trPlanner

Project instructions for every AI development assistant working in this repository (Claude Code
and its subagents). `CLAUDE.md` imports this file.
If an instruction elsewhere conflicts with this file, this file wins, unless the user says otherwise
in the current conversation.

---

## 1. Product vision

trPlanner is a **personal travel planner** for mobile. It helps a traveller organise trips, daily
itineraries, places, transportation, accommodation, meals, notes and reminders, and use all of it
**during the trip, including without an internet connection**.

> **The user plans the trip. The app organises, visualises, manages and remembers.**

It is meant to be a tool real people rely on abroad, not a portfolio demo. Reliability, offline
access and correct times matter more than feature count.

## 2. Non-negotiable product rules

1. **No AI at runtime.** The shipped app and backend must not call OpenAI, Anthropic, Gemini or any
   LLM/AI service. No generated itineraries, recommendations, chatbots, summaries, "smart"
   suggestions or background AI requests. No runtime token consumption. Reviewers must reject any
   dependency or code path that does this. (AI tools are for _development_ only.)
2. **The user decides.** The app never decides what to visit or reorders a plan on its own. Sorting
   by time is presentation, not a decision; it never silently rewrites the user's stored order.
3. **Offline-first.** Previously synced trips must open, display and accept supported edits with
   no connectivity. Local edits are queued and synced later; they are never silently lost.
4. **Never blindly overwrite.** Sync uses versioned, conflict-aware merging (see `offline-sync`
   skill). Neither "client always wins" nor "server always wins" is acceptable as the only rule.
5. **Times are timezone-correct.** Never assume the device timezone is the trip timezone. Every
   event time carries an IANA timezone. A flight departs in one zone and arrives in another.
6. **One source of truth per concept.** Map markers, timeline rows and list rows are views of the
   same domain records. Never create a parallel dataset for a view.
7. **Users only ever see their own data.** Every server query is scoped by the authenticated user.
8. **Optional means optional.** Most item fields (time, location, cost…) are nullable. The UI and
   domain must handle "unknown" gracefully.

## 3. Technology principles

The stack is proposed in [docs/decisions/0001-proposed-stack.md](docs/decisions/0001-proposed-stack.md)
with trade-offs. **It is a proposal until the user approves it in Phase 0.** Once accepted, ADRs
in `docs/decisions/` are binding; change them only through a new ADR (`/adr`).

Fixed by the user: React Native + Expo + TypeScript (mobile), TypeScript REST API (backend),
PostgreSQL (server source of truth), SQLite (on-device store), offline-first.

General rules:

- TypeScript `strict` everywhere. No `any`; use `unknown` + narrowing. No non-null `!` assertions
  without a comment explaining why it is safe.
- Prefer the platform and the framework over libraries. Every new dependency must justify itself
  (what it replaces, size, maintenance, Expo compatibility). Ask before adding a dependency that
  is not listed in an accepted ADR.
- No premature abstraction: extract on the third real use, not the first.
- Boring, well-supported choices beat clever ones.

## 4. Repository layout (target)

```
apps/
  mobile/          Expo app (Expo Router, SQLite, sync client)
  api/             Fastify REST API, modular monolith
packages/
  shared/          Zod schemas, API contracts, domain types, pure domain logic (time, ordering)
docs/
  phases/          Phase specifications (scope + exit criteria) — the source for phase commands
  decisions/       Architecture Decision Records (ADRs)
  design/          Design direction, tokens rationale, screen specs
  STATUS.md        Current phase, approvals, open issues
.claude/           Claude Code agents, skills, commands
```

## 5. Architecture conventions

### Backend (modular monolith)

- One folder per module under `apps/api/src/modules/<module>/`: `routes.ts` (HTTP only),
  `service.ts` (business rules, transactions), `repository.ts` (queries), `schema.ts` (DB tables).
- Routes never touch the database directly. Services never know about HTTP.
- Modules talk to each other through exported service functions, never another module's tables.
- Request/response validation with Zod schemas imported from `packages/shared`.
- One error format for the whole API (see `api-design` skill).

### Mobile

- Expo Router for navigation; screens in `app/` are thin. Feature code in `src/features/<feature>/`
  (components, hooks, local repositories). Shared UI in `src/ui/`. Design tokens in `src/ui/theme/`.
- **The UI reads from SQLite**, never directly from the network, for all trip data. Network is
  used by the sync engine, auth, and online-only features (place search).
- Business logic (time math, ordering, validation, reminder computation) lives in pure functions,
  preferably in `packages/shared`, and is unit-tested without React.
- Global client state is minimal: ephemeral UI state only (e.g. selected item on map/timeline).

### Shared contracts

- `packages/shared` is the only place API request/response shapes are defined. Both sides import it.
- Pure, dependency-light code only (Zod, date library). No React, no Node-only APIs.

## 6. Coding standards

- Naming: `camelCase` values/functions, `PascalCase` types/components, `kebab-case` file names
  except React components (`PascalCase.tsx`). DB identifiers `snake_case`.
- Functions do one thing; files stay focused. Prefer explicit return types on exported functions.
- Discriminated unions for variants (item types, sync results, async state). Exhaustive `switch`
  with a `never` check.
- Every screen and data-dependent component handles **loading, empty, error and success** states
  explicitly.
- No commented-out code, no `console.log` left behind (use the logger on the API).
- Comments explain _why_, not _what_.
- Lint + format + typecheck must pass. Fix the cause of a lint error; do not disable rules inline
  without a justification comment.

## 7. Database conventions (summary — details in `database-conventions` skill)

- PostgreSQL is the source of truth. SQLite is a local replica plus an outbox of pending changes.
- Primary keys: UUIDv7 generated **on the client** (needed for offline creation).
- Every syncable table has: `id`, `user_id`, `version` (server-incremented int), `created_at`,
  `updated_at`, `deleted_at` (soft-delete tombstone), `server_seq` (per-user change cursor).
- Real foreign keys, `NOT NULL` where the domain requires it, `CHECK` constraints for enums and
  invariants (e.g. `end_date >= start_date`). Indexes for every foreign key and every hot query.
- Migrations are generated, reviewed and committed. Never edit an applied migration.
- Timestamps that are instants: `timestamptz`. Wall-clock event times: local datetime + IANA tz
  (see `datetime-timezones` skill). Calendar days: `date`.
- Money: integer minor units + ISO 4217 currency code. Never floats.

## 8. Offline-first principles (summary — details in `offline-sync` skill)

- Local write = SQLite row change + outbox entry, in one local transaction. UI updates instantly.
- Sync = push outbox (idempotent, versioned) then pull changes since cursor.
- Conflicts are detected by version and resolved by a 3-way field merge; true conflicts (same field
  changed on both sides) are surfaced to the user, never silently dropped.
- Deletes are tombstones, so they sync.
- Sync triggers: app foreground, connectivity regained, after local writes (debounced), manual
  pull-to-refresh. Retries use exponential backoff; permanent errors are surfaced, not looped.
- Offline map tiles are **not** in scope for v1. Offline _data_ is.

## 9. Security requirements

- Passwords hashed with Argon2id. Never log secrets, tokens, passwords or full request bodies.
- Access tokens short-lived; refresh tokens rotated, stored hashed server-side, stored in
  `expo-secure-store` on the device (never AsyncStorage/SQLite).
- Every query on user data filters by `user_id` from the verified session — never from the request
  body. Tests must cover cross-user access attempts (expect 404, not 403, to avoid leaking existence).
- Validate all input at the API boundary with Zod. Parameterised queries only (the ORM does this;
  never string-concatenate SQL).
- Rate-limit auth endpoints. Password reset tokens: single-use, hashed, short expiry; responses do
  not reveal whether an email exists.
- Third-party API keys (maps/places) live on the server when possible; mobile-only keys are
  restricted by bundle id/package name.
- Secrets in `.env` files that are git-ignored; commit `.env.example` only.

## 10. Testing expectations (details in `testing-strategy` skill)

- `packages/shared` domain logic: unit tests, including timezone/DST and ordering edge cases.
- API: integration tests against a real PostgreSQL (not mocks) for every endpoint, including
  validation errors and cross-user access.
- Sync: tests for idempotent replay, version conflicts, merge, tombstones, cursor pagination.
- Mobile: component tests for non-trivial components and hooks (React Native Testing Library);
  E2E flows (Maestro) for the critical journeys added from Phase 3 onward.
- A bug fix includes a test that fails without the fix.

## 11. Definition of done (per task and per phase)

A piece of work is done only when:

1. It implements the approved scope — no more, no less. Out-of-scope ideas go to `docs/STATUS.md`
   under "Deferred".
2. Typecheck, lint, format check and all tests pass (`/run-checks`).
3. New behaviour has tests at the right level.
4. Loading, empty, error and offline states are handled for affected screens.
5. Accessibility basics are met (labels, roles, 44pt touch targets, dynamic type, contrast).
6. No runtime AI, no secrets committed, no `any`.
7. Migrations are included and reversible-by-forward-fix.
8. The reviewer agent has reviewed it and blocking findings are fixed.
9. `docs/STATUS.md` is updated, and the completion report is delivered to the user.

## 12. How agents and assistants must work

### Workflow (every phase, every non-trivial task)

1. Inspect the repo. 2. Read this file and the relevant phase spec in `docs/phases/`.
2. Understand current implementation and `docs/STATUS.md`. 4. Identify the current phase.
3. Write a plan. **Stop and get the user's approval.** 6. Implement only the approved scope.
4. Run checks. 8. Review (reviewer agent). 9. Report. 10. **Wait for approval before the next phase.**

The `phase-workflow` skill holds the plan and report templates.

### Approval rules — always ask the user before:

- Starting a phase, or anything outside the current phase's scope.
- Any architecture decision not already covered by an accepted ADR (write an ADR draft with options).
- Adding a dependency not named in an accepted ADR.
- Destructive changes: dropping/renaming tables or columns, deleting files you did not create,
  rewriting sync protocol semantics, changing auth flows.
- Changing this file, an accepted ADR, or a phase spec.

### Never

- Never move to the next phase automatically.
- Never implement multiple phases in one go.
- Never add runtime AI features or AI SDK dependencies.
- Never weaken a test to make it pass.

### Agents (`.claude/agents/`)

| Agent              | Owns                                                                      | Writes code?   |
| ------------------ | ------------------------------------------------------------------------- | -------------- |
| `architect`        | Tech decisions, ADRs, schemas, contracts, phase plans                     | Docs only      |
| `product-ux`       | Flows, screen specs, interaction & visual design, copy, a11y requirements | Docs only      |
| `mobile-engineer`  | `apps/mobile`, client sync engine, mobile tests                           | Yes            |
| `backend-engineer` | `apps/api`, DB migrations, `packages/shared` contracts                    | Yes            |
| `qa-engineer`      | Test plans, test code, running checks, acceptance verification            | Tests only     |
| `reviewer`         | Code, security and rule-compliance review                                 | No (read-only) |

### Skills (`.claude/skills/`)

`phase-workflow`, `travel-domain`, `datetime-timezones`, `offline-sync`, `database-conventions`,
`api-design`, `expo-react-native`, `mobile-ui-craft`, `maps`, `notifications-reminders`,
`testing-strategy`. Load the relevant skill **before** working in its area.

External design skills (`taste-skill` → `design-taste-frontend`, and `scroll-craft`) are
**web/landing-page** skills. Use them only as described in
[docs/design/external-skills.md](docs/design/external-skills.md) — never run their HTML build or
browser-gate pipelines against the React Native app.

### The user

An experienced frontend developer (TypeScript, component architecture, performance) learning
React Native, mobile architecture, backend, databases, offline sync, testing and notifications.
Do not explain frontend basics. **Do** explain mobile- and backend-specific decisions briefly
when they come up (why, trade-off, what to watch for). `/learn <topic>` is for deeper explanations.
