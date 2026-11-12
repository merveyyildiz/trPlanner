@AGENTS.md

## Claude Code specifics

- Agents: `.claude/agents/`. Skills: `.claude/skills/`. Commands: `.claude/commands/` (run as `/name`).
- Use AskUserQuestion for approval gates (plan approval, ADR choices, dependency additions).
- The `taste-skill` and `nateherk-design` (scroll-craft) plugins are enabled for this project via
  `.claude/settings.json`; see `docs/design/external-skills.md` for when to use them.

- Don't commit to git without permission.
