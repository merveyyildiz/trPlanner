# Design tokens — trPlanner

Reference for implementors. All values come from `docs/design/direction.md`.
Components consume **semantic tokens only** — no raw hex, no magic numbers.

## Colour tokens

### Semantic (theme-aware)

```
bg            Screen background
surface       Cards, input backgrounds
surfaceRaised Elevated cards, sheets, modals
text          Primary text
textMuted     Secondary text, labels, timestamps
accent        Primary action, active indicators
accentText    Text on accent background
border        Hairlines, dividers, input borders
danger        Error text, destructive actions
warning       Warning text, caution
success       Success text, online indicator
```

### Light values

| Token      | Hex     | Contrast on bg                                                                             |
| ---------- | ------- | ------------------------------------------------------------------------------------------ |
| text       | #1C1917 | 16.3:1                                                                                     |
| textMuted  | #78716C | 4.7:1                                                                                      |
| accent     | #C4654A | 4.6:1 (large text OK, small text borderline — used on bg for buttons, not small body text) |
| accentText | #FFFFFF | 4.6:1 on accent                                                                            |
| danger     | #C43333 | 5.2:1                                                                                      |
| warning    | #C48B2A | 4.5:1                                                                                      |
| success    | #3D7A5F | 5.8:1                                                                                      |

### Dark values

| Token                | Hex     | Contrast on bg (#141210) |
| -------------------- | ------- | ------------------------ |
| text (#E8E4DA)       | #E8E4DA | 13.2:1                   |
| textMuted (#9C9789)  | #9C9789 | 5.6:1                    |
| accent (#D4795E)     | #D4795E | 4.8:1                    |
| accentText (#141210) | #141210 | 4.8:1 on accent          |
| danger (#E85454)     | #E85454 | 5.0:1                    |
| warning (#D4A03A)    | #D4A03A | 6.2:1                    |
| success (#4AAF7C)    | #4AAF7C | 6.8:1                    |

### Kind colours (consistent across themes)

| Kind      | Hex     | Token name      |
| --------- | ------- | --------------- |
| Meal      | #E8843A | `kindMeal`      |
| Transport | #4A7CC4 | `kindTransport` |
| Stay      | #8B6CC4 | `kindStay`      |
| Place     | #4AAF7C | `kindPlace`     |
| Activity  | #C4A43A | `kindActivity`  |
| Note      | #78716C | `kindNote`      |

On dark surfaces, these use 15% opacity backgrounds with full-opacity text/icons.

## Spacing scale (4px base)

| Token        | Value |
| ------------ | ----- |
| `space.xs`   | 4     |
| `space.sm`   | 8     |
| `space.md`   | 12    |
| `space.lg`   | 16    |
| `space.xl`   | 24    |
| `space.xxl`  | 32    |
| `space.xxxl` | 48    |

Screen horizontal padding: 16px (gutter).
Card internal padding: 16px.
Section vertical spacing: 24–32px.
List item vertical padding: 12px.

## Radius

| Token         | Value | Use                           |
| ------------- | ----- | ----------------------------- |
| `radius.sm`   | 6     | Chips, badges, small controls |
| `radius.md`   | 8     | Buttons, inputs               |
| `radius.lg`   | 12    | Cards, sheets                 |
| `radius.full` | 9999  | Circular elements             |

## Typography

Implementation: `expo-font` loads Outfit (display) and Inter (body).
Fallback: system font if loading fails.

| Token           | Font   | Size | Weight | lineHeight (multiplier) | letterSpacing |
| --------------- | ------ | ---- | ------ | ----------------------- | ------------- |
| `displayLarge`  | Outfit | 32   | 700    | 1.1                     | -0.64         |
| `displayMedium` | Outfit | 24   | 600    | 1.15                    | -0.24         |
| `displaySmall`  | Outfit | 20   | 600    | 1.2                     | 0             |
| `titleLarge`    | Inter  | 18   | 600    | 1.3                     | 0             |
| `titleMedium`   | Inter  | 16   | 600    | 1.3                     | 0             |
| `bodyLarge`     | Inter  | 16   | 400    | 1.5                     | 0             |
| `bodyMedium`    | Inter  | 14   | 400    | 1.5                     | 0.14          |
| `bodySmall`     | Inter  | 12   | 400    | 1.4                     | 0.24          |
| `labelLarge`    | Inter  | 14   | 500    | 1.3                     | 0.28          |
| `labelMedium`   | Inter  | 12   | 500    | 1.3                     | 0.36          |
| `labelSmall`    | Inter  | 10   | 500    | 1.2                     | 0.4           |

`allowFontScaling` stays on by default. Only `labelSmall` may use `maxFontSizeMultiplier={1.5}`
for very small decorative labels.

## Motion

| Token             | Value                          | Use                  |
| ----------------- | ------------------------------ | -------------------- |
| `duration.fast`   | 150                            | Hover/press feedback |
| `duration.normal` | 200                            | UI transitions       |
| `duration.slow`   | 300                            | Complex transitions  |
| `easing.standard` | cubic-bezier(0.23, 1, 0.32, 1) | Most UI animations   |
| `easing.enter`    | cubic-bezier(0.22, 1, 0.36, 1) | Elements entering    |
| `easing.exit`     | cubic-bezier(0.4, 0, 1, 1)     | Elements leaving     |

Reduce-motion: replace transforms with opacity or instant changes.

## Elevation

| Token            | iOS shadow                     | Android elevation |
| ---------------- | ------------------------------ | ----------------- |
| `elevation.none` | —                              | 0                 |
| `elevation.sm`   | offset(0,1) blur(3) #1C19170A  | 2                 |
| `elevation.md`   | offset(0,4) blur(12) #1C191719 | 4                 |
| `elevation.lg`   | offset(0,8) blur(24) #1C19171F | 8                 |

## Touch targets

Minimum 44×44pt. Use `hitSlop` when the visual element is smaller.
Buttons: minimum height 44pt, horizontal padding 16pt.
IconButton: 44×44pt touch area, 24×24pt icon.
