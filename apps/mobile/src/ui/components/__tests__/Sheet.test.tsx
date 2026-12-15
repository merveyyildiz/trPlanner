import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from '../../theme';
import { Sheet } from '../Sheet';

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderSheet(props: { visible: boolean; onDismiss?: () => void }) {
  const onDismiss = props.onDismiss ?? jest.fn();
  const view = (visible: boolean) => (
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider scheme="light">
        <Sheet visible={visible} onDismiss={onDismiss} title="Ne eklemek istiyorsun?">
          <Text>içerik</Text>
        </Sheet>
      </ThemeProvider>
    </SafeAreaProvider>
  );
  const utils = render(view(props.visible));
  return { ...utils, onDismiss, rerenderWith: (visible: boolean) => utils.rerender(view(visible)) };
}

describe('Sheet (native)', () => {
  it('renders nothing while hidden', () => {
    renderSheet({ visible: false });
    expect(screen.queryByText('içerik')).toBeNull();
  });

  it('shows its title and content when visible', () => {
    renderSheet({ visible: true });
    expect(screen.getByText('Ne eklemek istiyorsun?')).toBeTruthy();
    expect(screen.getByText('içerik')).toBeTruthy();
  });

  it('opens when visible flips to true and unmounts after the exit animation', () => {
    jest.useFakeTimers();
    try {
      const { rerenderWith } = renderSheet({ visible: false });
      act(() => rerenderWith(true));
      expect(screen.getByText('içerik')).toBeTruthy();
      act(() => rerenderWith(false));
      // Still mounted while the exit animation runs, gone once it finished.
      expect(screen.getByText('içerik')).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.queryByText('içerik')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks to dismiss when the backdrop is pressed, without hiding itself', () => {
    const { onDismiss } = renderSheet({ visible: true });
    fireEvent.press(screen.getByLabelText('Close sheet', { includeHiddenElements: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.getByText('içerik')).toBeTruthy();
  });
});
