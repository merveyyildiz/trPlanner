import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider } from '../../theme';
import { ToastProvider, useToast } from '../Toast';

function Trigger({ onUndo }: { onUndo?: () => void }) {
  const toast = useToast();
  return (
    <>
      <Trigger.Button label="plain" onPress={() => toast.show({ message: 'Silindi' })} />
      <Trigger.Button
        label="undo"
        onPress={() =>
          toast.show({
            message: 'Taşındı',
            action: { label: 'Geri al', onPress: onUndo ?? jest.fn() },
          })
        }
      />
    </>
  );
}
Trigger.Button = function TriggerButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { Pressable, Text } = require('react-native');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`show ${label}`} onPress={onPress}>
      <Text>{label}</Text>
    </Pressable>
  );
};

function setup(onUndo?: () => void) {
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <Trigger onUndo={onUndo} />
      </ToastProvider>
    </ThemeProvider>,
  );
}

describe('Toast', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('announces the message and disappears after 3 s', () => {
    setup();
    fireEvent.press(screen.getByLabelText('show plain'));
    expect(screen.getByText('Silindi')).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Silindi');
    act(() => jest.advanceTimersByTime(3100));
    expect(screen.queryByText('Silindi')).toBeNull();
  });

  it('keeps an action toast for 5 s and runs the action once', () => {
    const onUndo = jest.fn();
    setup(onUndo);
    fireEvent.press(screen.getByLabelText('show undo'));
    act(() => jest.advanceTimersByTime(4900));
    expect(screen.getByText('Taşındı')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Geri al' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Taşındı')).toBeNull();
  });
});
