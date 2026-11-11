---
description: 'Phase 2 — Authentication. Register, login, logout, password reset and offline-tolerant sessions, end to end. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 2 — Authentication

Run Phase 2 of trPlanner. The scope is defined **only** by `docs/phases/02-auth.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `architect`.

Phase-specific guidance:

- Security is the focus: follow AGENTS.md §9 and `api-design` → Auth. The reviewer runs an explicit security pass.
- Backend contracts and endpoints first, then mobile screens on top of the real API.
- Explain token rotation, hashing, and why tokens live in secure-store, briefly, for the user.

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start Phase 3 (/phase-3-trips). Wait for the user.
