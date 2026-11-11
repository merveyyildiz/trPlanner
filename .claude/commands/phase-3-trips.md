---
description: 'Phase 3 — Trips, destinations & days. Trips with destinations and generated days, built local-first: SQLite + outbox + happy-path sync push/pull. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 3 — Trips, destinations & days

Run Phase 3 of trPlanner. The scope is defined **only** by `docs/phases/03-trips.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `architect`.

Phase-specific guidance:

- This phase introduces the first syncable entities AND the sync endpoints. Follow `offline-sync` exactly; conflict UI and robust retries are Phase 4 — do not build them now beyond what the spec lists.
- Day generation and upcoming/past logic are pure functions in `packages/shared` with the timezone test matrix.
- Explain transactions, idempotency and the outbox pattern briefly when they first appear.

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start Phase 4 (/phase-4-sync-engine). Wait for the user.
