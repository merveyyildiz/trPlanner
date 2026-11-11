---
description: Draft an Architecture Decision Record for a technical question (options, trade-offs, recommendation), ask you to decide, and record the decision. Usage /adr choose a drag-and-drop library for the timeline.
argument-hint: '<decision to make>'
---

# Architecture decision

Decision: $ARGUMENTS

1. If empty, ask what needs deciding. Check `docs/decisions/` for an existing ADR on the topic; if
   one exists, this becomes a superseding ADR — say so.
2. Delegate to `architect`: draft `docs/decisions/NNNN-<slug>.md` (next number) from
   `0000-template.md`, status **Proposed**, at least two real options, verified facts with source
   links, a recommendation, and a "Why this matters" line for the user.
3. Present the options to the user concisely and ask for the decision (AskUserQuestion in Claude
   Code). Recommended option first.
4. Record the decision: set status Accepted (or Rejected), fill "Decision" quoting the user, mark a
   superseded ADR accordingly, add it to the Decisions table in `docs/STATUS.md`.
5. Do not implement anything. If the decision changes skills or AGENTS.md, list the needed edits and
   ask before applying them.
