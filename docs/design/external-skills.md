# External design skills: taste-skill and scroll-craft

Both skills are real, installed Claude Code plugins on this machine (verified 2026-11-10):

| Skill        | Plugin / install name      | Source                             | Skill ID                                                                                | Version seen |
| ------------ | -------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------- | ------------ |
| taste-skill  | `taste-skill@taste-skill`  | github.com/Leonxlnx/taste-skill    | `design-taste-frontend` (invoked as `taste-skill:design-taste-frontend` in Claude Code) | 2.5.1        |
| scroll-craft | `nateherk-design@nateherk` | github.com/nateherkai/scroll-craft | `scroll-craft` (invoked as `nateherk-design:scroll-craft`)                              | 0.3.1        |

## What they actually are — and the mismatch

Both are built for **websites**, not native apps:

- **taste-skill** builds professional company/landing websites as static HTML/CSS (or inside
  React/Next/Vue/Svelte/Astro web projects). It ships an HTML starter, a CSS system, a photo
  pipeline, and a real-browser checker and "finish gate" (a `Stop` hook that runs `gate.mjs`; it
  needs Node 22+ and Chrome/Edge/Chromium). Its rules are written for pages at 1440/1024/768/390 px.
- **scroll-craft** builds premium scroll-driven marketing pages (layered heroes, scrollytelling),
  with a scroll engine, kie.ai image/video generation, and screenshot verification.

Running either skill's full workflow on the React Native app would produce wrong advice (HTML
sections, browser gates, photo heroes) and could trigger hooks/pipelines that don't apply.

## How we use them

### 1. Principles for the mobile design system (Phase 1, and any UI review)

`product-ux` reads these reference files **as reading material**, extracts the principles that
transfer to native mobile, and writes the translated result into `docs/design/direction.md` and
`docs/design/tokens.md`. Do not invoke the skills themselves for this; read the files.

Locate them (the version folder changes on update): Glob
`~/.claude/plugins/cache/taste-skill/**/skills/taste-skill/references/*.md` and
`~/.claude/plugins/cache/nateherk/**/skills/scroll-craft/references/*.md`.

| File                                                    | What transfers to trPlanner                                                                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scroll-craft `references/taste.md`                      | Spacing rhythm (tight vs generous, more space above headings), two-family typography limit, tracking by size, optical correction. Directly applicable to RN tokens. |
| scroll-craft `references/feel.md`                       | Designing the _feeling_ sequence before features — useful for onboarding, empty states and the first-trip journey.                                                  |
| taste-skill `references/system.md`                      | Thinking in one coherent system; token discipline.                                                                                                                  |
| taste-skill `references/motion.md`                      | Restraint: micro-interactions that answer touch, one entrance, reduced-motion rest states. Translate hover rules to press/haptics; ignore hover/cursor specifics.   |
| taste-skill `references/copy-voice.md`, `copy-tells.md` | Plain, specific copy and the list of "AI-sounding" tells to avoid — applies 1:1 to UX copy.                                                                         |
| taste-skill `references/icons.md`                       | Icon consistency principles (ignore web-specific asset sourcing).                                                                                                   |
| taste-skill `references/perf.md`                        | Read for awareness only; mobile perf rules live in `expo-react-native`.                                                                                             |

**Do not transfer:** "one section per screen" page rules, photograph-led heroes, shader/WebGL
effects, browser breakpoints, the gate/checker scripts, kie.ai generation, HTML starters.

### 2. Full use: the app's marketing landing page (optional, Phase 10)

If the user wants a website for the app, that is exactly what these skills are for. Run it as a
separate web project folder (e.g. `site/`, outside `apps/mobile`) and invoke the skill normally:
`/taste-skill:design-taste-frontend` or `/nateherk-design:scroll-craft`, following their own
instructions (scroll-craft asks to run its `scripts/doctor.mjs` first). Use real app screenshots.

### 3. Reviewing UI for "generic / AI-made" look

When the user says a screen looks generic, `product-ux` re-reads `copy-tells.md` and the taste
references and critiques the screen against them, translated to mobile.

## Installation status and setup

### Claude Code (already done on this machine)

Enabled in `~/.claude/settings.json` and declared for the project in `.claude/settings.json`
(so a fresh clone prompts to install the marketplaces). Official install commands, for another
machine:

```
/plugin marketplace add Leonxlnx/taste-skill
/plugin install taste-skill@taste-skill
/plugin marketplace add nateherkai/scroll-craft
/plugin install nateherk-design
/reload-plugins
```

Note (2026-11-10): in the setup session, `nateherk-design:scroll-craft` appeared in the skill list,
but `taste-skill:design-taste-frontend` did not, although the plugin is enabled and its files are
cached. Run `/plugin` to check it is loaded; reinstall if not. Reading the reference files (use 1)
works either way.
