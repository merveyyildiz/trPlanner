---
description: Inspect the repository and docs/STATUS.md, determine where the project really stands, and recommend the next phase to run. Read-only — changes nothing.
argument-hint: '[optional question]'
---

# Where are we, and what's next?

Read-only. Do not modify any file and do not start a phase.

User note: $ARGUMENTS

1. Read `AGENTS.md`, `docs/STATUS.md`, and the phase specs in `docs/phases/`.
2. Inspect the actual repository (tree, package.json files, migrations, routes, screens, tests,
   git log if available). **Trust code over docs.**
3. For the phase marked current (and the previous one), compare its exit criteria with what exists.
4. Report:

```
## Current state         (one paragraph: phase, state, what works today)
## Docs vs code drift    (anything STATUS claims that the code doesn't support, or vice versa) — or "none"
## Open items            (unchecked exit criteria, deferred items, known issues that block progress)
## Recommendation        Run /<command> next — because …
                         (if the current phase isn't complete: what to finish first and how)
## Before you run it     (setup or decisions the user should prepare)
```

If `docs/STATUS.md` looks stale, say so and list the corrections, but do not apply them.
