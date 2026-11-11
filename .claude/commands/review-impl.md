---
description: Review the current implementation (uncommitted changes, a path, or the current phase's work) for correctness, security, sync safety, timezone handling, accessibility, scope and AGENTS.md compliance. Read-only report; fixes only after you approve.
argument-hint: "[path | 'phase' | 'diff'] (default: diff, falling back to current phase)"
---

# Review current implementation

Target: $ARGUMENTS

- `diff` or empty → uncommitted + staged changes (`git diff HEAD`); if not a git repo or no
  diff, the files touched by the current phase (from `docs/STATUS.md` / phase report).
- `phase` → everything implemented for the current phase.
- a path → that file or folder.

1. Delegate to the `reviewer` agent with the target and the current phase spec path.
2. Present its findings table as-is (do not soften severities).
3. Ask the user which findings to fix. Do **not** fix anything until they answer. When fixing, route
   each fix to the owning engineer agent, add a test for each BLOCKING correctness fix, and re-run
   the reviewer on the changed files.
