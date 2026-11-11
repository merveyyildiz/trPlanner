---
description: 'Phase 0 — Foundations & architecture. Sets up the monorepo, tooling and both app skeletons, and gets the core architecture ADRs approved. No product features. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 0 — Foundations & architecture

Run Phase 0 of trPlanner. The scope is defined **only** by `docs/phases/00-foundations.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `architect`.

Phase-specific guidance:

- Start with decisions: walk the user through ADR 0001 (stack) item by item; they may change any line. Then propose ADRs for schema v1 and sync protocol v1 from the `travel-domain` and `offline-sync` skills.
- Verify versions live (current Expo SDK, Drizzle expo-sqlite support, Fastify + zod type provider) with WebFetch before pinning — do not rely on memory.
- The environment is Windows: give PowerShell-compatible commands, and note that iOS builds need EAS or a Mac. Docker Desktop and pnpm may need installing first — check and tell the user.
- Explain monorepo + Metro resolution and dev builds vs Expo Go briefly (the user is new to mobile).

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start Phase 1 (/phase-1-design-system). Wait for the user.
