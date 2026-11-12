# Design direction — Warm Earth

Approved 2026-11-11. This document is the visual identity reference for trPlanner.

## Identity

trPlanner feels like a **well-worn travel journal** — warm, calm, reliable. It is a tool you trust
abroad, not a dashboard and not a social app. The palette draws from natural materials: terracotta,
warm stone, forest green. The typography pairs a display face with character (Outfit) and a highly
legible body face (Inter).

## Principles (translated from taste-skill / scroll-craft references)

1. **Typography carries identity.** Outfit for headings — geometric but warm, tight tracking at
   large sizes. Inter for body — neutral, highly legible, tabular figures for times. Two families,
   no more.
2. **Spacing rhythm over borders.** Group by proximity; more space above a heading than below it.
   4px base scale. Contrast between tight groups and generous section breaks.
3. **One accent, used with purpose.** Terracotta (#C4654A) owns the primary action and key
   indicators. It is never scattered — one role per screen.
4. **Kind colours are consistent everywhere.** A meal is always orange, transport always blue,
   a stay always purple — in timeline rows, map markers, chips, and list items.
5. **Copy is specific and human.** "No plans for Tuesday yet" beats "No data". No filler verbs
   (elevate, seamless, unleash). No exclamation marks in body text.
6. **Motion explains change, not decorates.** 150–250ms for transitions, springs for drag/drop.
   Reduce-motion: replace movement with fades or instant changes.
7. **Depth through shadow with offset.** Tinted shadows to the surface hue, not pure black.
   Three elevation steps maximum.

## Colour palette

### Light theme

| Role           | Token           | Value   | Use                              |
| -------------- | --------------- | ------- | -------------------------------- |
| Background     | `bg`            | #FAFAF7 | Screen background                |
| Surface        | `surface`       | #F2F0EB | Cards, inputs                    |
| Surface raised | `surfaceRaised` | #FFFFFF | Elevated cards, sheets           |
| Text           | `text`          | #1C1917 | Primary text                     |
| Text muted     | `textMuted`     | #78716C | Secondary text, labels           |
| Accent         | `accent`        | #C4654A | Primary actions, active states   |
| Accent text    | `accentText`    | #FFFFFF | Text on accent                   |
| Border         | `border`        | #E7E5E0 | Hairlines, dividers              |
| Danger         | `danger`        | #C43333 | Errors, destructive actions      |
| Warning        | `warning`       | #C48B2A | Warnings, caution states         |
| Success        | `success`       | #3D7A5F | Success states, online indicator |

### Dark theme

Derived from the same hue family. Light text on dark needs: slightly more line-height, a touch more
tracking, one step more weight (reference: taste.md typography section).

| Role           | Token           | Value   |
| -------------- | --------------- | ------- |
| Background     | `bg`            | #141210 |
| Surface        | `surface`       | #1E1C19 |
| Surface raised | `surfaceRaised` | #292622 |
| Text           | `text`          | #E8E4DA |
| Text muted     | `textMuted`     | #9C9789 |
| Accent         | `accent`        | #D4795E |
| Accent text    | `accentText`    | #141210 |
| Border         | `border`        | #33302B |
| Danger         | `danger`        | #E85454 |
| Warning        | `warning`       | #D4A03A |
| Success        | `success`       | #4AAF7C |

### Kind colours (same in both themes, with opacity adjustment for dark)

| Kind      | Colour  | Use                               |
| --------- | ------- | --------------------------------- |
| Meal      | #E8843A | Restaurants, food stops           |
| Transport | #4A7CC4 | Flights, trains, buses, transfers |
| Stay      | #8B6CC4 | Hotels, hostels, accommodation    |
| Place     | #4AAF7C | Saved places, attractions         |
| Activity  | #C4A43A | Tours, experiences, events        |
| Note      | #78716C | Text notes, reminders             |

## Typography

| Style         | Font   | Size | Weight | Line height | Tracking |
| ------------- | ------ | ---- | ------ | ----------- | -------- |
| displayLarge  | Outfit | 32   | 700    | 1.1         | -0.02em  |
| displayMedium | Outfit | 24   | 600    | 1.15        | -0.01em  |
| displaySmall  | Outfit | 20   | 600    | 1.2         | 0        |
| titleLarge    | Inter  | 18   | 600    | 1.3         | 0        |
| titleMedium   | Inter  | 16   | 600    | 1.3         | 0        |
| bodyLarge     | Inter  | 16   | 400    | 1.5         | 0        |
| bodyMedium    | Inter  | 14   | 400    | 1.5         | 0.01em   |
| bodySmall     | Inter  | 12   | 400    | 1.4         | 0.02em   |
| labelLarge    | Inter  | 14   | 500    | 1.3         | 0.02em   |
| labelMedium   | Inter  | 12   | 500    | 1.3         | 0.03em   |
| labelSmall    | Inter  | 10   | 500    | 1.2         | 0.04em   |

## Shape

| Token          | Value | Use                            |
| -------------- | ----- | ------------------------------ |
| `radiusSmall`  | 6     | Small controls (chips, badges) |
| `radiusMedium` | 8     | Inputs, buttons                |
| `radiusLarge`  | 12    | Cards, sheets                  |
| `radiusFull`   | 9999  | Circular avatars, pills        |

## Motion

- UI transitions: 150–250ms, ease-out (cubic-bezier(0.23, 1, 0.32, 1))
- Press feedback: scale(0.98), opacity 0.85, 90ms
- Sheet expand: spring (damping: 20, stiffness: 200)
- Enter from scale(0.95) + opacity 0, never scale(0)
- Reduce-motion: opacity transitions only, no position/scale changes
- Haptics: light on press, medium on toggle, success on sync complete

## Elevation

| Level | Shadow                                                        |
| ----- | ------------------------------------------------------------- |
| 0     | none                                                          |
| 1     | 0 1px 3px rgba(28,25,23,0.08), 0 1px 2px rgba(28,25,23,0.06)  |
| 2     | 0 4px 12px rgba(28,25,23,0.10), 0 2px 4px rgba(28,25,23,0.06) |
| 3     | 0 8px 24px rgba(28,25,23,0.12), 0 4px 8px rgba(28,25,23,0.08) |

## Icon system

Lucide Icons via `lucide-react-native`. 24×24 default, 2px stroke, round caps. Consistent with
the warm, approachable character. Used alongside kind colours — never colour alone to convey meaning.

## Navigation

Bottom tabs appear inside a trip: Overview, Days, Places. The trip list screen has no tabs.
Auth screens are a separate stack. Headers follow platform conventions with custom styling.
