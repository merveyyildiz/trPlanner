/**
 * Pure rule: developer screens show in dev builds, and in a release build only when the build sets
 * `EXPO_PUBLIC_DEV_TOOLS=1` (the EAS `preview` profile, ADR 0020 Part 6).
 */
export function devToolsEnabledFor(isDev: boolean, flag: string | undefined): boolean {
  return isDev || flag === '1';
}

/**
 * Metro inlines `process.env.EXPO_PUBLIC_*` only when it is written out literally, so the variable
 * is read here and not through a dynamic lookup.
 */
export function isDevToolsEnabled(): boolean {
  return devToolsEnabledFor(__DEV__, process.env.EXPO_PUBLIC_DEV_TOOLS);
}
