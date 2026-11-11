---
description: 'Phase 1 — Design system & app shell. Defines the visual identity with you, then implements tokens, core components and the navigation shell. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 1 — Design system & app shell

Run Phase 1 of trPlanner. The scope is defined **only** by `docs/phases/01-design-system.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `product-ux`.

Phase-specific guidance:

- `product-ux` first reads the taste references listed in `docs/design/external-skills.md` and presents 2–3 distinct design directions. The user chooses before any token is implemented.
- Do not invoke taste-skill or scroll-craft workflows on the app; translate principles into RN tokens.
- Load `mobile-ui-craft` and follow its accessibility checklist as blocking criteria.

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start Phase 2 (/phase-2-auth). Wait for the user.
