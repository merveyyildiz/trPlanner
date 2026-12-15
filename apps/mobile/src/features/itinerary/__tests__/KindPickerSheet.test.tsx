import { fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider } from '@/ui/theme';

import { KindPickerSheet } from '../components/KindPickerSheet';

// The native sheet is a native Modal with animation; behaviour under test is what the sheet contains.
jest.mock('@/ui/components/Sheet', () => {
  const { View, Text } = require('react-native');
  return {
    Sheet: ({
      visible,
      title,
      children,
    }: {
      visible: boolean;
      title?: string;
      children: unknown;
    }) =>
      visible ? (
        <View>
          <Text>{title}</Text>
          {children}
        </View>
      ) : null,
  };
});
// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

function renderPicker(visible = true, ideas = false) {
  const onPick = jest.fn();
  render(
    <ThemeProvider scheme="light">
      <KindPickerSheet visible={visible} ideas={ideas} onPick={onPick} onDismiss={jest.fn()} />
    </ThemeProvider>,
  );
  return onPick;
}

describe('KindPickerSheet', () => {
  it('asks what to add and offers Aktivite, Yeme & içme, Ulaşım, Konaklama and Not', () => {
    renderPicker();
    expect(screen.getByText('Ne eklemek istiyorsun?')).toBeTruthy();
    for (const name of ['Aktivite', 'Yeme & içme', 'Ulaşım', 'Konaklama', 'Not']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('hints what Konaklama will ask for', () => {
    renderPicker();
    expect(screen.getByRole('button', { name: 'Konaklama' }).props.accessibilityHint).toBe(
      'Giriş ve çıkış günlerini seçeceksin',
    );
  });

  it.each([
    ['Aktivite', 'activity'],
    ['Yeme & içme', 'meal'],
    ['Ulaşım', 'transport'],
    ['Konaklama', 'stay'],
    ['Not', 'note'],
  ])('%s reports %s', (name, kind) => {
    const onPick = renderPicker();
    fireEvent.press(screen.getByRole('button', { name }));
    expect(onPick).toHaveBeenCalledWith(kind);
  });

  it('hides what needs a date in Fikirler', () => {
    renderPicker(true, true);
    for (const name of ['Aktivite', 'Yeme & içme', 'Not']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: 'Ulaşım' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Konaklama' })).toBeNull();
  });

  it('renders nothing while closed', () => {
    renderPicker(false);
    expect(screen.queryByText('Ne eklemek istiyorsun?')).toBeNull();
  });
});
