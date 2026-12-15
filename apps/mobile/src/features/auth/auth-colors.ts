import { withOpacity, type Theme } from '@/ui';

// The login and register screens were drawn in a fixed light palette. They now read the same
// theme tokens as the rest of the app, so the page, cards and text follow light and dark mode.
// Names keep the Material-style roles the screens already use.
export function authColors(theme: Theme) {
  const c = theme.color;
  return {
    surface: c.surfaceRaised,
    surfaceLow: c.surface,
    surfaceLowest: c.surface,
    surfaceHigh: c.border,
    surfaceContainer: c.surfaceTint,
    onSurface: c.text,
    onSurfaceVariant: c.textMuted,
    primary: c.accent,
    onPrimary: c.accentText,
    outlineVariant: c.border,
    outline: c.outline,
    secondary: c.teal,
    secondaryContainer: c.teal,
    onSecondaryContainer: c.teal,
    tertiary: c.success,
    error: c.danger,
    riverTiber: withOpacity(c.teal, 0.25),
  } as const;
}

export type AuthColors = ReturnType<typeof authColors>;
