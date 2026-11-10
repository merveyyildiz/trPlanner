---
name: phase-workflow
description: The trPlanner phase-by-phase development workflow — how to inspect, plan, get approval, implement, check, review and report a phase, plus the plan and report templates and how to update docs/STATUS.md. Use at the start and end of every phase command and whenever planning non-trivial work.
---

# Phase workflow

trPlanner is built in phases defined in `docs/phases/NN-*.md`. Each phase spec has **Goal**,
**In scope**, **Out of scope**, **Deliverables**, **Exit criteria** and **Decisions to make**.
`docs/STATUS.md` records which phase is current and what was approved.

## The 10 steps

1. **Inspect** the repo: directory tree, package.json files, git log (if git exists), recent
   changes. Do not trust docs over code.
2. **Read** `AGENTS.md`, `docs/STATUS.md`, the phase spec, and accepted ADRs.
3. **Understand** what already exists for this phase (partial work from earlier sessions).
4. **Confirm the phase.** If the requested phase's prerequisites (listed in its spec) are not
   complete in `docs/STATUS.md`, stop and tell the user which ones are missing.
5. **Plan.** Delegate to `architect` (and `product-ux` for phases with UI) to produce the plan.
   Then present it to the user using the *Plan template* below and **stop for approval**.
   Decisions needed → present them as options with a recommendation (AskUserQuestion).
   Record accepted decisions as ADRs (status Accepted).
6. **Implement only the approved scope.** Delegate by layer: `backend-engineer` for
   `apps/api` + contracts, `mobile-engineer` for `apps/mobile`. Backend contracts first when
   both are involved, so mobile builds on real shapes. Small tasks may be done directly by the
   main session if no specialist context is needed.
7. **Check.** `qa-engineer` adds missing tests, runs all checks, and verifies exit criteria.
8. **Review.** `reviewer` reviews the full phase diff. Fix BLOCKING findings (via the owning
   engineer), then re-run checks. Max two fix rounds; if still blocked, report to the user.
9. **Report** using the *Report template*. Update `docs/STATUS.md`.
10. **Stop.** Do not start the next phase. Suggest it and wait for the user.

If the session is interrupted mid-phase, `docs/STATUS.md` "In progress" notes must make it possible
to resume: update them at each step boundary.

## Scope discipline
- Anything not in the phase's *In scope* list is out of scope, even if it seems small.
- Discovered work → `docs/STATUS.md` → *Deferred* with one line of context.
- If an exit criterion turns out to be impossible or wrong, report it; do not silently redefine it.

## Plan template (shown to the user)

```
# Phase N — <name>: plan

## What you'll have at the end        (2–4 user-visible outcomes)
## Decisions needed                   (each: options, trade-offs, recommendation) — or "none"
## Steps                              (numbered; owner agent; main files/modules)
## Data model / contract changes      (tables, migrations, endpoints)
## Tests                              (what will prove it works)
## Out of scope (explicitly)          
## Risks
## New dependencies                   (name — why — alternative considered) — or "none"
## Learning focus                     (1–3 concepts this phase teaches, optional)

Approve this plan? (approve / change …)
```

## Report template (shown to the user at the end)

```
# Phase N — <name>: report

## Status            COMPLETE | PARTIAL (why)
## Delivered         (bullets mapped to deliverables)
## Exit criteria     (table: criterion | ✅/❌ | evidence)
## Checks            (typecheck / lint / tests / e2e → results)
## Review            (verdict; findings fixed; findings deferred with reason)
## Files changed     (grouped by app/package)
## Decisions made    (ADR links)
## Deferred / known issues
## How to try it     (exact commands / screens to open)
## Suggested next    Phase N+1 — <name> (run /phase-… when ready)
```

## Updating docs/STATUS.md
- Set *Current phase* and its state: `planning` → `approved` → `implementing` → `verifying` →
  `complete` (only after the report is delivered; the user's approval of the report moves the
  pointer to the next phase).
- Append to *Approvals log*: date, phase, what was approved (plan / decision / completion).
- Keep *Deferred* and *Known issues* current. Remove items when resolved.
