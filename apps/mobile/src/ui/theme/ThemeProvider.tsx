import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import { darkTheme, lightTheme, type ColorScheme, type Theme } from './themes';
import { loadThemePreference, saveThemePreference, type ThemePreference } from './theme-preference';

const ThemeContext = createContext<Theme | null>(null);

type PreferenceValue = {
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
};

const PreferenceContext = createContext<PreferenceValue | null>(null);

type ThemeProviderProps = {
  children: ReactNode;
  // Lets the dev gallery and tests force a scheme instead of following the user's choice.
  scheme?: ColorScheme;
};

// Pushing the choice into Appearance makes native pieces (date picker, alerts, status
// surfaces) follow it too, not just our own tokens. `'auto'` hands control back to the system.
function applyToNative(preference: ThemePreference): void {
  // react-native-web's Appearance has no setter; there are no native surfaces to sync there.
  if (typeof Appearance.setColorScheme !== 'function') return;
  Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
}

export function ThemeProvider({ children, scheme }: ThemeProviderProps) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  // A choice made before the stored value finished loading must not be overwritten by it.
  const chosen = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadThemePreference().then((stored) => {
      if (!cancelled && !chosen.current) {
        setPreferenceState(stored);
        applyToNative(stored);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    chosen.current = true;
    setPreferenceState(next);
    applyToNative(next);
    void saveThemePreference(next);
  }, []);

  const resolved: ColorScheme = scheme ?? (system === 'dark' ? 'dark' : 'light');
  const theme = useMemo(() => (resolved === 'dark' ? darkTheme : lightTheme), [resolved]);
  const preferenceValue = useMemo(
    () => ({ preference, setPreference }),
    [preference, setPreference],
  );

  return (
    <PreferenceContext.Provider value={preferenceValue}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </PreferenceContext.Provider>
  );
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (theme === null) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }
  return theme;
}

export function useThemePreference(): PreferenceValue {
  const value = useContext(PreferenceContext);
  if (value === null) {
    throw new Error('useThemePreference must be used inside <ThemeProvider>');
  }
  return value;
}
