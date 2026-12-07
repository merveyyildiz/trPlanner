/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures: the indexed rows are created in the same test, so they exist */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { makeItem, ROME, timed } from '@/test-utils/itinerary-fixtures';
import { ThemeProvider } from '@/ui/theme';

import type { DayRow } from '../day-timeline';
import { TimelineList, type TimelineListProps } from '../components/TimelineList';
import { TimelineRow } from '../components/TimelineRow';
import { buildRowViews } from '../timeline-model';
import type { ItineraryItem } from '../types';

// The native list needs the UI runtime. This stand-in keeps the contract the component relies on:
// renders `data` in the given order and exposes a real `reorderItems`.
jest.mock('react-native-reorderable-list', () => {
  const { FlatList } = require('react-native');
  return {
    __esModule: true,
    default: ({
      data,
      renderItem,
      keyExtractor,
      ListHeaderComponent,
      ListFooterComponent,
      ListEmptyComponent,
    }: Record<string, never>) => (
      <FlatList
        data={data}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={ListHeaderComponent}
        ListFooterComponent={ListFooterComponent}
        ListEmptyComponent={ListEmptyComponent}
      />
    ),
    reorderItems: (data: unknown[], from: number, to: number) => {
      const next = [...data];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    },
    useReorderableDrag: () => () => undefined,
  };
});
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));

type Props = Partial<Omit<TimelineListProps, 'rows'>> & { items: ItineraryItem[] };

function renderList({ items, ...props }: Props) {
  const onReorder = jest.fn().mockResolvedValue(undefined);
  const onReorderError = jest.fn();
  const utils = render(
    <ThemeProvider scheme="light">
      <TimelineList
        rows={items.map((item): DayRow => ({ kind: 'stored', item }))}
        mode="day"
        dayTz={ROME}
        onOpen={jest.fn()}
        onReorder={onReorder}
        onRowAction={jest.fn()}
        onReorderError={onReorderError}
        {...props}
      />
    </ThemeProvider>,
  );
  return { ...utils, onReorder, onReorderError };
}

const rowOf = (title: string) => screen.getByLabelText(new RegExp(`, ${title}, `));
const act = (title: string, actionName: string) =>
  fireEvent(rowOf(title), 'accessibilityAction', { nativeEvent: { actionName } });
const titlesInOrder = () =>
  screen.getAllByLabelText(/, Aktivite/).map((node) => String(node.props.accessibilityLabel));

describe('TimelineList order (AGENTS rule 2)', () => {
  it('renders in stored sort_key order, not time order', () => {
    renderList({
      items: [
        timed('late', '14:00', { title: 'Late', sort_key: 'a0' }),
        timed('early', '09:00', { title: 'Early', sort_key: 'a1' }),
        makeItem({ id: 'none', title: 'None', sort_key: 'a2' }),
      ],
    });
    const labels = titlesInOrder();
    expect(labels[0]).toContain('Late');
    expect(labels[1]).toContain('Early');
    expect(labels[2]).toContain('None');
  });

  it('renders an empty list without rows', () => {
    renderList({ items: [], empty: <></> });
    expect(screen.queryAllByLabelText(/, Aktivite/)).toHaveLength(0);
  });
});

describe('accessibility move actions', () => {
  const untimed = () => [
    makeItem({ id: 'x', title: 'X' }),
    makeItem({ id: 'y', title: 'Y' }),
    makeItem({ id: 'z', title: 'Z' }),
  ];

  it('"Yukarı taşı" writes one row with the right neighbours', async () => {
    const { onReorder } = renderList({ items: untimed() });
    act('Z', 'moveUp');
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith(
      'z',
      { afterItemId: 'x', beforeItemId: 'y' },
      { clearTime: false },
    );
  });

  it('"Aşağı taşı" writes one row with the right neighbours', async () => {
    const { onReorder } = renderList({ items: untimed() });
    act('X', 'moveDown');
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith(
      'x',
      { afterItemId: 'y', beforeItemId: 'z' },
      { clearTime: false },
    );
  });

  it('offers no move up on the first row and no move down on the last', () => {
    renderList({ items: untimed() });
    const names = (title: string) =>
      (rowOf(title).props.accessibilityActions as { name: string }[]).map((a) => a.name);
    expect(names('X')).not.toContain('moveUp');
    expect(names('X')).toContain('moveDown');
    expect(names('Z')).not.toContain('moveDown');
    expect(names('Y')).toEqual(expect.arrayContaining(['moveUp', 'moveDown', 'moveToDay']));
  });

  it('labels the actions in Turkish', () => {
    renderList({ items: untimed() });
    const labels = (rowOf('Y').props.accessibilityActions as { label?: string }[]).map(
      (a) => a.label,
    );
    expect(labels).toEqual(
      expect.arrayContaining(['Yukarı taşı', 'Aşağı taşı', 'Başka güne taşı', 'Fikirlere taşı']),
    );
  });

  it('reports a failed write and snaps back', async () => {
    const onReorder = jest.fn().mockRejectedValue(new Error('disk'));
    const { onReorderError } = renderList({ items: untimed(), onReorder });
    act('Z', 'moveUp');
    await waitFor(() => expect(onReorderError).toHaveBeenCalledTimes(1));
    const labels = titlesInOrder();
    expect(labels[2]).toContain(', Z, ');
  });
});

describe('out-of-order time prompt', () => {
  const clock = () => [
    timed('a', '09:00', { title: 'A' }),
    timed('b', '11:00', { title: 'B' }),
    timed('c', '13:00', { title: 'C' }),
  ];

  it('does not prompt or write anything until the user decides', () => {
    const { onReorder } = renderList({ items: clock() });
    act('A', 'moveDown');
    expect(screen.getByText('Saat sırası bozuluyor')).toBeTruthy();
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('Vazgeç reverts and writes nothing', () => {
    const { onReorder } = renderList({ items: clock() });
    act('A', 'moveDown');
    fireEvent.press(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(onReorder).not.toHaveBeenCalled();
    expect(titlesInOrder()[0]).toContain(', A, ');
    expect(screen.queryByText('Saat sırası bozuluyor')).toBeNull();
  });

  it('Saati koru writes only the moved row and keeps its time', async () => {
    const { onReorder } = renderList({ items: clock() });
    act('A', 'moveDown');
    fireEvent.press(screen.getByRole('button', { name: 'Saati koru' }));
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith(
      'a',
      { afterItemId: 'b', beforeItemId: 'c' },
      { clearTime: false },
    );
  });

  it('Saati temizle clears the time in the same single write', async () => {
    const { onReorder } = renderList({ items: clock() });
    act('A', 'moveDown');
    fireEvent.press(screen.getByRole('button', { name: 'Saati temizle' }));
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith(
      'a',
      { afterItemId: 'b', beforeItemId: 'c' },
      { clearTime: true },
    );
  });

  it('moving an untimed row never prompts, even among timed rows', async () => {
    const items = [timed('a', '09:00', { title: 'A' }), makeItem({ id: 'u', title: 'U' })];
    const { onReorder } = renderList({ items: [...items, timed('c', '13:00', { title: 'C' })] });
    act('U', 'moveDown');
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Saat sırası bozuluyor')).toBeNull();
  });
});

describe('TimelineRow variants', () => {
  function row(items: ItineraryItem[], index: number, mode: 'day' | 'ideas' = 'day') {
    const views = buildRowViews(items, ROME, mode);
    const item = items[index] as ItineraryItem;
    return render(
      <ThemeProvider scheme="light">
        <TimelineRow
          item={item}
          view={views[index]!}
          mode={mode}
          isFirst={index === 0}
          isLast={index === items.length - 1}
          onPress={jest.fn()}
        />
      </ThemeProvider>,
    );
  }

  it('untimed: no time text, label says Saatsiz', () => {
    row([makeItem({ id: 'a', title: 'Kolezyum' })], 0);
    expect(screen.getByLabelText('Saatsiz, Kolezyum, Aktivite')).toBeTruthy();
  });

  it('start only: time without end or duration', () => {
    row([timed('a', '09:30', { title: 'Kolezyum' })], 0);
    expect(screen.getByText('09:30')).toBeTruthy();
    expect(screen.queryByText(/sa|dk/)).toBeNull();
  });

  it('start + end: both times and the exact duration', () => {
    row([timed('a', '09:30', { end_local: '2026-05-01T11:00', end_tz: ROME })], 0);
    expect(screen.getByText('09:30')).toBeTruthy();
    expect(screen.getByText('11:00')).toBeTruthy();
    expect(screen.getByText('1 sa 30 dk')).toBeTruthy();
  });

  it('start + duration: approximate end and duration', () => {
    row([timed('a', '09:30', { duration_minutes: 120 })], 0);
    expect(screen.getByText('≈ 11:30')).toBeTruthy();
    expect(screen.getByText('≈ 2 sa')).toBeTruthy();
  });

  it('duration only: duration chip without a time', () => {
    row([makeItem({ id: 'a', duration_minutes: 120 })], 0);
    expect(screen.getByText('≈ 2 sa')).toBeTruthy();
    expect(screen.queryByText(/^\d\d:\d\d$/)).toBeNull();
  });

  it('overlap: shows the other title in a chip', () => {
    row(
      [
        timed('a', '09:00', { title: 'Müze', duration_minutes: 120 }),
        timed('b', '10:00', { title: 'Öğle yemeği', duration_minutes: 60 }),
      ],
      1,
    );
    expect(screen.getByText('Çakışıyor · Müze')).toBeTruthy();
  });

  it('gap: shows the free time before the row', () => {
    row(
      [timed('a', '09:00', { duration_minutes: 60 }), timed('b', '11:15', { title: 'Sonra' })],
      1,
    );
    expect(screen.getByText('1 sa 15 dk boş')).toBeTruthy();
    expect(screen.getByLabelText('1 saat 15 dakika boş')).toBeTruthy();
  });

  it('out of order: marked in the accessible label as well as visually', () => {
    row([timed('a', '12:00', { title: 'Geç' }), timed('b', '09:00', { title: 'Erken' })], 1);
    expect(screen.getByLabelText(/Erken.*Saat sırası dışında/)).toBeTruthy();
  });

  it('ideas: shows the kept time muted and a Güne ekle button', () => {
    const onAction = jest.fn();
    const items = [timed('a', '09:30', { title: 'Fikir', day_id: null })];
    render(
      <ThemeProvider scheme="light">
        <TimelineRow
          item={items[0]!}
          view={buildRowViews(items, ROME, 'ideas')[0]!}
          mode="ideas"
          isFirst
          isLast
          onPress={jest.fn()}
          onAction={onAction}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('önceki saat 09:30')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Fikir öğesini güne ekle' }));
    expect(onAction).toHaveBeenCalledWith('moveToDay', items[0]);
  });
});

// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
