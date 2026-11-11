# Phase 1 — Design system & app shell

**Prerequisites:** Phase 0 complete.
**Agents:** product-ux (lead for direction), mobile-engineer, qa-engineer, reviewer.
**Skills:** mobile-ui-craft, expo-react-native; external principles per `docs/design/external-skills.md`.

## Goal

A distinctive visual identity, implemented as tokens and core components, plus the navigation shell
the rest of the app will live in.

## Decisions to make

1. Design direction: product-ux presents 2–3 distinct directions (type pairing, palette, shape
   language, motion character, one described sample screen each). User chooses.
2. Icon set (e.g. a single consistent icon family; licence check).
3. Navigation structure: trips list → trip (overview / days / saved places) → day (timeline/map);
   tabs vs stack decision.

## In scope

- `docs/design/direction.md` (chosen direction + rationale), `docs/design/tokens.md`.
- Theme tokens (light + dark), font loading, `ThemeProvider`, `useTheme`.
- Core components listed in `mobile-ui-craft` (Text, Button, IconButton, TextField, Card, ListRow,
  Sheet, EmptyState, ErrorState, Skeleton, Banner, Chip, Divider, Screen).
- Expo Router shell: route groups `(auth)` and `(app)` with placeholder screens and the planned
  navigation structure; header patterns; safe areas; Android back behaviour.
- A dev-only `/dev/gallery` route showing every component in every state (living style guide).
- Component tests for interactive components (states + a11y roles/labels).

## Out of scope

Real data, auth logic, forms beyond TextField behaviour, maps, timeline.

## Exit criteria

- [ ] User approved the design direction (logged in STATUS approvals).
- [ ] No raw colours/sizes in components outside `src/ui/theme`.
- [ ] Gallery renders all components in light & dark, at 100% and 200% font scale without clipping.
- [ ] All touchables ≥44pt with roles and labels (tests prove it).
- [ ] Contrast of token pairs meets 4.5:1 / 3:1 (documented table in tokens.md).
- [ ] Reduce-motion respected by animated components.
- [ ] `pnpm check` passes; reviewer APPROVE.
