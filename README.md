# trPlanner

A personal, offline-first travel planner for mobile (Expo / React Native, TypeScript, Fastify,
PostgreSQL, SQLite). **The user plans the trip; the app organises, visualises and remembers it.**
No AI at runtime — AI assistants are used only to develop it.

> Status: development infrastructure ready; application not started. See [docs/STATUS.md](docs/STATUS.md).

---

## How development works

The app is built **phase by phase** with Claude Code following one fixed workflow:

```
inspect → read instructions → understand current code → identify phase
   → PLAN → ⏸ your approval → implement approved scope only
   → run checks → review → report → ⏸ your approval before the next phase
```

Nothing moves to the next phase on its own, and architecture decisions are presented to you as
options (ADRs) before anything is built.

### Where things live

| Path | What |
|---|---|
| [AGENTS.md](AGENTS.md) | The project rulebook: vision, non-negotiables, architecture, standards, security, testing, definition of done. Read by every assistant. |
| [CLAUDE.md](CLAUDE.md) | Imports AGENTS.md for Claude Code + Claude-specific notes. |
| [docs/phases/](docs/phases/) | One spec per phase: goal, scope, out-of-scope, decisions, exit criteria. **The source of truth for what a phase includes.** |
| [docs/STATUS.md](docs/STATUS.md) | Current phase, state, approvals log, decisions, deferred ideas, known issues. |
| [docs/decisions/](docs/decisions/) | Architecture Decision Records. [0001](docs/decisions/0001-proposed-stack.md) is the proposed stack with trade-offs. |
| [docs/design/](docs/design/) | Design direction, tokens, screen specs; [external-skills.md](docs/design/external-skills.md) explains taste-skill / scroll-craft use. |
| `.claude/agents/` | Specialist agents. |
| `.claude/skills/` | Project skills. |
| `.claude/commands/` | Slash commands. |

### Phases

| Command | Phase | Builds |
|---|---|---|
| `/phase-0-foundations` | 0 | Monorepo, tooling, app skeletons, stack ADRs approved |
| `/phase-1-design-system` | 1 | Visual direction (you choose), tokens, components, navigation shell |
| `/phase-2-auth` | 2 | Register, login, logout, password reset, offline sessions |
| `/phase-3-trips` | 3 | Trips, destinations, generated days — local-first with basic sync |
| `/phase-4-sync-engine` | 4 | Conflict handling, retries, sync robustness |
| `/phase-5-itinerary-timeline` | 5 | Itinerary items, timeline, drag-and-drop, move between days |
| `/phase-6-places-maps` | 6 | Saved places, day map, marker ↔ list linking, place search |
| `/phase-7-bookings-notes` | 7 | Transport (timezones!), stays, food, notes, full trip overview |
| `/phase-8-reminders` | 8 | Local notifications and reminders |
| `/phase-9-expenses-documents` | 9 | Post-MVP: expenses, budget, offline documents |
| `/phase-10-release` | 10 | Regression, a11y/perf/security audits, EAS builds, deployment |

**Why this order differs from the original list:** offline sync moved from near the end to
Phases 3–4. Every feature writes data, and retrofitting offline-first onto features that were built
online-only means rewriting their data layer. Building sync with the first entity (trips) and making
it robust before adding more means every later feature gets offline support almost for free. Notes
were folded into Phase 7, and design system comes before auth so auth screens are built once.

Each phase command accepts an optional argument: `resume` (continue an interrupted phase),
`plan-only` (stop after the plan), or a focus note that can narrow but never widen the scope.

### General commands

| Command | Use it to | Changes code? |
|---|---|---|
| `/next-phase` | Inspect the repo + STATUS and get a recommendation for what to run next | No |
| `/phase-check [n]` | Verify a phase's exit criteria with evidence | No |
| `/review-impl [diff\|phase\|path]` | Code + security + sync + a11y review; fixes only after you pick them | Only after approval |
| `/run-checks [all\|api\|mobile\|shared\|e2e]` | Typecheck, lint, format, tests — truthful report | No |
| `/arch-review [area]` | Check layering, boundaries, ADR drift, dependency hygiene, overengineering | No |
| `/adr <question>` | Get options + recommendation for a technical decision, then record your choice | Docs only |
| `/learn <topic>` | Explanation of a mobile/backend/sync concept, grounded in this codebase | No |

Built-in commands that complement these: `/code-review`, `/security-review` (Claude Code).

### Agents

| Agent | Responsibility | Can edit |
|---|---|---|
| `architect` | Technical decisions, ADRs, schema/contract/sync design, phase plans | `docs/` only |
| `product-ux` | Flows, screen specs, visual direction, interaction, copy, a11y requirements | `docs/` only |
| `mobile-engineer` | Expo app, SQLite layer, client sync, maps, notifications | `apps/mobile` (+ pure shared logic) |
| `backend-engineer` | Fastify API, PostgreSQL & migrations, auth, sync endpoints, shared contracts | `apps/api`, `packages/shared` |
| `qa-engineer` | Test plans, test code, running checks, exit-criteria verification | Tests only |
| `reviewer` | Correctness, security, sync safety, timezone, a11y, scope, no-runtime-AI | Nothing (read-only) |

The phase command's main session orchestrates: planning → approval → backend → mobile → QA → review → report.

### Skills

| Skill | Covers |
|---|---|
| `phase-workflow` | The 10-step workflow, plan/report templates, STATUS updates |
| `travel-domain` | Entities, relationships, invariants, edge cases |
| `datetime-timezones` | Wall-clock + IANA storage, DST, cross-zone transport, test matrix |
| `offline-sync` | Outbox, versioned push/pull, 3-way merge, tombstones, retries |
| `database-conventions` | PostgreSQL + SQLite with Drizzle: naming, types, constraints, migrations |
| `api-design` | Fastify modules, contracts, error format, auth, rate limits |
| `expo-react-native` | App structure, dev builds, performance, gestures — web→mobile notes |
| `mobile-ui-craft` | Tokens, typography, states, motion, accessibility checklist |
| `maps` | react-native-maps, derived markers, two-way selection, search proxy |
| `notifications-reminders` | Fire-time computation, idempotent reconciliation, platform limits |
| `testing-strategy` | Test layers, tools, commands, mandatory matrices, E2E journeys |

---

## Setup

### Tools needed before Phase 0
Installed now: Node 24, git. Still needed:
- **pnpm** — `npm install -g pnpm` (or `corepack enable`).
- **Docker Desktop** — local PostgreSQL.
- **Android Studio** — Android emulator + SDK for dev builds.
- **Expo account + EAS CLI** — `npm install -g eas-cli`; required for iOS builds from Windows.
- **Maestro** (by Phase 3) — E2E tests; check Maestro's install docs for current Windows support (native or via WSL).
- A physical mid-range Android phone is strongly recommended for performance checks.

### Using Claude Code
Open the folder and run commands such as `/next-phase` or `/phase-0-foundations`.

### External design skills (taste-skill, scroll-craft)
They are **web landing-page** skills; this project uses their design principles for the mobile UI
and their full workflow only for an optional marketing site. Full details and install commands:
[docs/design/external-skills.md](docs/design/external-skills.md).

### Security housekeeping (do this now)
- `.mcp.json` holds a plaintext Google API key and is now git-ignored. Rotate the key if this
  folder was ever shared, and move it to an environment variable. Note: this file uses the
  `servers` key (VS Code MCP format); Claude Code expects `mcpServers`, so Claude Code ignores it.

---

## First step
Run **`/phase-0-foundations`**. It does not write code right away: it walks you through the
proposed stack (ADR 0001) and the core decisions, then presents a plan and waits for your approval.
