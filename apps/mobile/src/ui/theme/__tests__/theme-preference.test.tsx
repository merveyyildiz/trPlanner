import { act, render, screen } from '@testing-library/react-native';
import { Appearance, Text } from 'react-native';

import { ThemeProvider, useTheme, useThemePreference } from '../ThemeProvider';
import { parseThemePreference } from '../theme-preference';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn((key: string) => Promise.resolve(mockStore.get(key) ?? null)),
  setItemAsync: jest.fn((key: string, value: string) => {
    mockStore.set(key, value);
    return Promise.resolve();
  }),
}));

let mockApi: ReturnType<typeof useThemePreference> | null = null;

function Probe() {
  mockApi = useThemePreference();
  const theme = useTheme();
  return <Text>{`${mockApi.preference}/${theme.scheme}`}</Text>;
}

describe('theme preference', () => {
  beforeEach(() => {
    mockStore.clear();
    jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  });

  it('parses unknown values as system', () => {
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('purple')).toBe('system');
    expect(parseThemePreference(null)).toBe('system');
  });

  it('applies and persists a choice, handing control to Appearance', async () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await act(async () => {
      mockApi?.setPreference('dark');
    });
    expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('dark');
    expect(mockStore.get('ui.themePreference')).toBe('dark');
    expect(screen.getByText(/^dark\//)).toBeTruthy();

    await act(async () => {
      mockApi?.setPreference('system');
    });
    expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('auto');
  });

  it('restores the stored choice on start', async () => {
    mockStore.set('ui.themePreference', 'light');
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(await screen.findByText(/^light\//)).toBeTruthy();
    expect(Appearance.setColorScheme).toHaveBeenCalledWith('light');
  });
});
