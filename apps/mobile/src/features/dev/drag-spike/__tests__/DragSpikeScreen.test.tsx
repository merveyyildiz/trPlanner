import { fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider } from '@/ui/theme';

import { DragSpikeScreen } from '../DragSpikeScreen';
import { makeSpikeRows, moveItem } from '../mock';

// The native pieces cannot run under Jest (no UI runtime / native gesture handler), so this only
// proves both options mount and the toggle works. Drag behaviour is judged on a device
// (docs/spikes/drag-spike.md). The base Reanimated mock in jest.setup.js is extended here with
// the extra hooks the custom option uses.
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, ScrollView } = require('react-native');
  const identity = (value: unknown) => value;
  return {
    __esModule: true,
    default: { View, ScrollView, createAnimatedComponent: identity },
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useDerivedValue: (factory: () => unknown) => ({ value: factory() }),
    useAnimatedStyle: (factory: () => unknown) => factory(),
    useAnimatedProps: (factory: () => unknown) => factory(),
    useAnimatedRef: () => React.useRef(null),
    useAnimatedScrollHandler: () => undefined,
    useFrameCallback: () => undefined,
    useReducedMotion: () => false,
    withSpring: identity,
    measure: () => null,
    scrollTo: () => undefined,
  };
});
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  return {
    GestureDetector: ({ children }: { children: unknown }) => children,
    usePanGesture: () => ({}),
    GestureHandlerRootView: View,
  };
});
jest.mock('react-native-reorderable-list', () => {
  const { FlatList } = require('react-native');
  return {
    __esModule: true,
    default: ({
      data,
      renderItem,
      keyExtractor,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown; index: number }) => unknown;
      keyExtractor: (item: unknown) => string;
    }) => (
      <FlatList
        data={data}
        renderItem={renderItem as never}
        keyExtractor={keyExtractor as never}
        initialNumToRender={5}
      />
    ),
    reorderItems: (data: unknown[]) => data,
    useReorderableDrag: () => () => undefined,
  };
});

function renderScreen() {
  return render(
    <ThemeProvider scheme="light">
      <DragSpikeScreen />
    </ThemeProvider>,
  );
}

describe('DragSpikeScreen', () => {
  it('renders option A by default and option C after switching', () => {
    renderScreen();
    expect(screen.getByRole('tab', { name: 'A: reorderable-list', selected: true })).toBeTruthy();
    expect(screen.getByLabelText('Row 1')).toBeTruthy();

    fireEvent.press(screen.getByRole('tab', { name: 'C: custom GH3 + Reanimated' }));
    expect(
      screen.getByRole('tab', { name: 'C: custom GH3 + Reanimated', selected: true }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Row 1')).toBeTruthy();
  });
});

describe('spike mock data', () => {
  it('builds 60 rows with varied heights', () => {
    const rows = makeSpikeRows();
    expect(rows).toHaveLength(60);
    expect(new Set(rows.map((r) => r.height)).size).toBeGreaterThan(3);
  });

  it('moves an item without mutating the input', () => {
    const input = [1, 2, 3, 4];
    expect(moveItem(input, 0, 3)).toEqual([2, 3, 4, 1]);
    expect(input).toEqual([1, 2, 3, 4]);
  });
});
