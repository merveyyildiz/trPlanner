---
description: Verify whether a phase is complete by checking every exit criterion in its spec against the real code and running the checks. Usage /phase-check 3 (defaults to the current phase). Does not fix anything.
argument-hint: '[phase number]'
---

# Phase completion check

Phase to check: $ARGUMENTS (if empty, use the current phase from `docs/STATUS.md`).

Do not modify production code. You may only add evidence to the report. Do not mark anything
complete in `docs/STATUS.md` — the user decides.

1. Open the matching `docs/phases/NN-*.md`. Read "In scope", "Deliverables", "Exit criteria".
2. Delegate to `qa-engineer`: run the full check suite (`pnpm check`, plus `pnpm test:api`,
   `pnpm test:mobile`, `pnpm e2e` where the environment allows) and verify each exit criterion
   with evidence (test name, command output, file:line). Criteria needing a device/manual step:
   mark **MANUAL** and give the user exact steps to verify.
3. Check scope both ways: in-scope items missing, and out-of-scope work that slipped in.
4. Confirm the phase's decisions are recorded as Accepted ADRs.

Output:

```
## Verdict          COMPLETE | INCOMPLETE | COMPLETE PENDING MANUAL CHECKS
## Exit criteria    | criterion | ✅ ❌ MANUAL | evidence |
## Deliverables     | deliverable | present? | where |
## Checks           command → result
## Scope            missing in-scope items / out-of-scope additions
## To finish        ordered list of what remains (if any)
```
