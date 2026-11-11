---
name: mobile-ui-craft
description: trPlanner's mobile UI and interaction quality bar — design tokens, typography, spacing, colour, components, motion, haptics, empty/loading/error/offline states, and the accessibility checklist (screen readers, touch targets, dynamic type, contrast). Also explains how to use the external taste-skill and scroll-craft principles in a React Native app. Use for any design-system, screen, component or UX-copy work.
---

# Mobile UI craft & accessibility

The goal is a distinctive, calm, highly usable travel tool — not a dashboard template and not a
look-alike "AI app". Polish is in the details: spacing rhythm, type hierarchy, states, motion.

## Design system (implemented in `apps/mobile/src/ui/`)

- **Tokens** in `src/ui/theme/`: `color` (semantic: `bg`, `surface`, `surfaceRaised`, `text`,
  `textMuted`, `accent`, `accentText`, `danger`, `warning`, `success`, `border`, plus category
  colours for item kinds), `space` (4-based scale), `radius`, `type` (named text styles), `motion`
  (durations/easings), `elevation`. Light and dark themes from day one.
- Components consume **semantic tokens only** — no raw hex, no magic numbers in feature code.
- Core components (Phase 1): `Text` (variants), `Button`, `IconButton`, `TextField`, `Card`,
  `ListRow`, `Sheet` (bottom sheet), `EmptyState`, `ErrorState`, `Skeleton`, `Banner` (offline/sync),
  `Chip`, `Divider`, `Screen` (safe area + header). Add others only when two features need them.

## Visual principles (apply the taste references here)

- **Typography carries identity.** Max two families (one display with character, one highly legible
  text face), loaded with `expo-font`. Tight tracking on large sizes, comfortable line-height on
  body. Clear 4–5 step scale. Numbers in times use tabular figures if the font supports them.
- **Spacing rhythm:** contrast between tight groups and generous section breaks; more space above a
  heading than below it; group by proximity before adding borders/cards.
- **Colour with purpose:** one accent; kind colours (meal, transport, stay, place, activity) used
  consistently in timeline, map markers and chips so the same record looks the same everywhere.
- **Cards and lists:** strong hierarchy inside a row (time → title → secondary line), not
  everything bold. No nested cards.
- **Copy:** specific and human. "No plans for Tuesday yet — add a place or a meal" beats "No data".
  Avoid generic AI-sounding phrasing, exclamation marks and filler.

## Interaction & motion

- Motion explains change (an item moving between days, a sheet expanding), it doesn't decorate.
  150–250 ms for most transitions; springs for drag/drop; no long entrance choreography.
- Haptics: light on pickup/drop and toggles; success on completed sync of a conflict; never spam.
- Press feedback on every touchable (opacity/scale ≤ 0.98). Disabled states visibly different.
- Reduce motion: replace movement with fades or instant changes.

## States checklist (every data screen)

- **Loading:** skeletons shaped like the content for first load; never a full-screen spinner over
  data that already exists locally.
- **Empty:** first-use empty (explain + primary action) vs filtered empty (how to clear filter).
- **Error:** what happened in plain words + retry; keep the rest of the screen usable.
- **Offline:** banner when relevant; online-only actions disabled with an explanation.
- **Sync:** subtle indicator; conflicts surfaced with a clear resolve path.
- **Permission denied:** explain impact + "Open Settings".

## Accessibility checklist (blocking for done)

- Every touchable: `accessibilityRole`, `accessibilityLabel` (and `accessibilityHint` when the
  result isn't obvious), `accessibilityState` (selected/disabled/expanded).
- Touch targets ≥ 44×44 pt (use `hitSlop` when the visual is smaller).
- Dynamic type: text scales (`allowFontScaling` stays on); layouts survive 200% text — test it.
  Cap scaling only on tiny decorative labels with `maxFontSizeMultiplier`.
- Contrast ≥ 4.5:1 for body text, 3:1 for large text and essential icons, in both themes.
- Don't rely on colour alone (kind colour + icon + label).
- Logical focus order; group row content into one accessible element (`accessible` on the row)
  with a composed label ("08:30, Breakfast at Café Central, 1 hour").
- Drag-and-drop has an accessible alternative (move up / move down / move to day actions via
  `accessibilityActions`).
- Map: every marker's content is also reachable via the list; markers have labels.
- Test with VoiceOver (iOS) and TalkBack (Android) for each new screen flow.

## Using the external design skills (taste-skill, scroll-craft)

Both are installed Claude Code plugins built for **web landing pages**. Their pipelines (HTML
starters, browser gates, photo generation) do not apply to React Native screens. Use their
_principles_ only — see `docs/design/external-skills.md` for exactly which reference files to read
and when. Translate any guidance into RN tokens and components; never copy CSS.
