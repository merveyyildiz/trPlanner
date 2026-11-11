---
description: 'Phase 4 — Sync robustness & conflict handling. Makes sync trustworthy: 3-way merge, conflict UI, retries/backoff, failure states, entity registry, fault-injection tests. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 4 — Sync robustness & conflict handling

Run Phase 4 of trPlanner. The scope is defined **only** by `docs/phases/04-sync-engine.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `architect`.

Phase-specific guidance:

- No new domain entities in this phase. Every test in `offline-sync` → Required tests must exist and pass.
- `product-ux` specifies the conflict resolution UX before mobile implements it.
- The reviewer report must contain an explicit sync-safety section ("could any path lose user data?").

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start Phase 5 (/phase-5-itinerary-timeline). Wait for the user.
