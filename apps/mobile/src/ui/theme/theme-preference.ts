import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type ThemePreference = 'system' | 'light' | 'dark';

export const themePreferences: readonly ThemePreference[] = ['system', 'light', 'dark'];

// A device setting, not account data: it is never synced and survives logout. SecureStore is
// already a dependency and avoids adding a storage package for one string.
const KEY = 'ui.themePreference';

let webMemory: ThemePreference | null = null;

export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export async function loadThemePreference(): Promise<ThemePreference> {
  if (Platform.OS === 'web') {
    return webMemory ?? 'system';
  }
  try {
    return parseThemePreference(await SecureStore.getItemAsync(KEY));
  } catch {
    return 'system';
  }
}

export async function saveThemePreference(preference: ThemePreference): Promise<void> {
  if (Platform.OS === 'web') {
    webMemory = preference;
    return;
  }
  try {
    await SecureStore.setItemAsync(KEY, preference);
  } catch {
    // The choice still applies for this session; it just will not survive a restart.
  }
}
