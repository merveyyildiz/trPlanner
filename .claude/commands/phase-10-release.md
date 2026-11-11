---
description: 'Phase 10 — Final QA & release preparation. Regression, accessibility, performance and security audits, account deletion, EAS builds and backend deployment. Plans first and waits for your approval before implementing.'
argument-hint: '[optional: resume | plan-only | focus note]'
disable-model-invocation: true
---

# Phase 10 — Final QA & release preparation

Run Phase 10 of trPlanner. The scope is defined **only** by `docs/phases/10-release.md`.

User input for this run: $ARGUMENTS

- `resume` → read "In progress" in `docs/STATUS.md` and continue from the recorded step.
- `plan-only` → stop after presenting the plan (steps 1–5).
- Anything else → treat as a focus note that may narrow, but never widen, the spec's scope.

## Procedure

Load the `phase-workflow` skill and follow its 10 steps exactly, using its plan and report templates.
Lead agent for planning: `qa-engineer`.

Phase-specific guidance:

- No new features. Findings are fixed by the owning engineer, each with a test.
- Run the built-in `/security-review` in addition to the reviewer agent.
- If the user wants a marketing site, plan it as a separate `site/` web project using taste-skill / scroll-craft in full (see `docs/design/external-skills.md`).

## Hard stops (do not skip)

1. **Prerequisites:** if `docs/STATUS.md` does not show the prerequisite phases listed in the spec as
   `complete`, stop and explain what is missing.
2. **Decisions:** present every item under "Decisions to make" as options with a recommendation and
   wait for the user's choice. Record each as an ADR (Accepted, quoting the decision).
3. **Plan approval:** present the plan and **stop**. Write no application code until the user approves.
4. **Scope:** implement only the approved plan. New ideas → STATUS "Deferred".
5. **Done:** run `/run-checks`-equivalent checks, get the `reviewer` verdict, verify every exit
   criterion with evidence, update `docs/STATUS.md`, deliver the report.
6. **Stop.** Do not start anything else. Wait for the user.
