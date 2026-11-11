---
description: 'Phase 5 — Daily itinerary & timeline. Itinerary items and the day timeline: add/edit, untimed items, drag-and-drop reorder, move between days, accessible alternatives. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 5 — Daily itinerary & timeline

Run Phase 5 of trPlanner. The scope is defined **only** by `docs/phases/05-itinerary-timeline.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `product-ux`.

Phase-specific guidance:

- `product-ux` writes the interaction spec (drag behaviour, time conflicts, untimed items) first; the architect then plans the drag library spike (two options on a real Android device) and records an ADR.
- Performance matters: profile drag on a mid-range Android device and report numbers.
- Only `activity` and `note` item kinds are fully built here; place/meal/transport/stay kinds come later.

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start Phase 6 (/phase-6-places-maps). Wait for the user.
