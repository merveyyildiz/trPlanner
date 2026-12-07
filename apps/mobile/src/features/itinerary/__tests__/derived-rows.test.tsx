/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures: the indexed rows are created in the same test, so they exist */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  arrivalRowFor,
  stayRowsForDay,
  type ArrivalRow,
  type IsoDate,
  type StayRow,
} from '@trplanner/shared';

import { makeItem, ROME } from '@/test-utils/itinerary-fixtures';
import { buildTransportRowModel } from '@/features/transport/transport-model';
import type { TransportDetail } from '@/features/transport/types';
import { ThemeProvider } from '@/ui/theme';
import { ToastProvider } from '@/ui/components/Toast';

import { DerivedTimelineRow, StayBandStrip } from '../components/DerivedRow';
import { TimelineList, type TimelineListProps } from '../components/TimelineList';
import { TimelineRow } from '../components/TimelineRow';
import type { DayRow, DerivedRow } from '../day-timeline';
import { buildRowViews } from '../timeline-model';
import type { ItineraryItem } from '../types';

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
    // The mock exposes whether a row asked for a drag handle: derived rows never call this hook.
    useReorderableDrag: () => () => undefined,
  };
});
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

const IST = 'Europe/Istanbul';
const BUD = 'Europe/Budapest';

const detail = (extra: Partial<TransportDetail> = {}): TransportDetail => ({
  id: 'flight',
  trip_id: 'trip-1',
  mode: 'flight',
  carrier: 'Turkish Airlines',
  number: 'TK1035',
  from_name: null,
  to_name: null,
  from_code: 'IST',
  to_code: 'BUD',
  terminal: null,
  gate: null,
  platform: null,
  coach: null,
  seat: '14C',
  travel_class: null,
  version: 1,
  server_seq: 1,
  created_at: '',
  updated_at: '',
  deleted_at: null,
  ...extra,
});

const flightItem = makeItem({
  id: 'flight',
  kind: 'transport',
  title: 'Uçak · IST → BUD',
  start_local: '2026-05-01T22:30',
  start_tz: IST,
  end_local: '2026-05-02T00:40',
  end_tz: BUD,
  booking_ref: 'ABC123',
});

function wrap(node: React.ReactNode) {
  return (
    <ThemeProvider scheme="light">
      <ToastProvider>{node}</ToastProvider>
    </ThemeProvider>
  );
}

describe('TimelineRow transport variant', () => {
  const model = buildTransportRowModel(flightItem, detail(), BUD);
  const renderRow = (onAction = jest.fn(), isFirst = true, isLast = true) => {
    render(
      wrap(
        <TimelineRow
          item={flightItem}
          view={buildRowViews([flightItem], BUD, 'day')[0]!}
          transport={model}
          mode="day"
          isFirst={isFirst}
          isLast={isLast}
          onPress={jest.fn()}
          onAction={onAction}
        />,
      ),
    );
    return onAction;
  };

  it('shows the route, both times in their zones, +1, the duration and the seat', () => {
    renderRow();
    expect(screen.getByText('IST → BUD')).toBeTruthy();
    expect(screen.getByText('22:30')).toBeTruthy();
    expect(screen.getByText('00:40 +1')).toBeTruthy();
    expect(screen.getByText('İstanbul')).toBeTruthy(); // departure zone differs from the day's
    expect(screen.getByText('Turkish Airlines TK1035')).toBeTruthy();
    expect(screen.getByText('3 sa 10 dk')).toBeTruthy();
    expect(screen.getByText('14C')).toBeTruthy();
    expect(screen.getByText('Uçak')).toBeTruthy();
  });

  it('reads as one element in words, without the codes', () => {
    renderRow();
    const row = screen.getByRole('button', { name: /^Uçuş,/ });
    expect(row.props.accessibilityLabel).toContain('Varış ertesi gün 00:40 Budapeşte saati');
    expect(row.props.accessibilityLabel).not.toContain('IST');
  });

  it('has a separate copy button and no move-to-day / move-to-ideas actions', () => {
    renderRow(jest.fn(), false, false);
    expect(screen.getByRole('button', { name: 'Rezervasyon kodunu kopyala' })).toBeTruthy();
    const names = (
      screen.getByRole('button', { name: /^Uçuş,/ }).props.accessibilityActions as {
        name: string;
      }[]
    ).map((a) => a.name);
    expect(names).toEqual(
      expect.arrayContaining(['moveUp', 'moveDown', 'edit', 'delete', 'copyRef']),
    );
    expect(names).not.toContain('moveToDay');
    expect(names).not.toContain('moveToIdeas');
  });

  it('routes the copyRef action to the screen', () => {
    const onAction = renderRow();
    fireEvent(screen.getByRole('button', { name: /^Uçuş,/ }), 'accessibilityAction', {
      nativeEvent: { actionName: 'copyRef' },
    });
    expect(onAction).toHaveBeenCalledWith('copyRef', flightItem);
  });

  it('renders -1 as a typographic minus badge in the time column', () => {
    const item = makeItem({
      id: 'm',
      kind: 'transport',
      title: 'HNL → AKL',
      start_local: '2026-05-02T10:00',
      start_tz: 'Pacific/Auckland',
      end_local: '2026-05-01T20:00',
      end_tz: 'Pacific/Honolulu',
    });
    render(
      wrap(
        <TimelineRow
          item={item}
          view={buildRowViews([item], 'Pacific/Auckland', 'day')[0]!}
          transport={buildTransportRowModel(item, detail(), 'Pacific/Auckland')}
          mode="day"
          isFirst
          isLast
          onPress={jest.fn()}
        />,
      ),
    );
    expect(screen.getByText('20:00 −1')).toBeTruthy();
  });

  it('a transport item without detail renders as a generic row', () => {
    const item = makeItem({ id: 'g', kind: 'transport', title: 'Eski ulaşım' });
    render(
      wrap(
        <TimelineRow
          item={item}
          view={buildRowViews([item], ROME, 'day')[0]!}
          mode="day"
          isFirst
          isLast
          onPress={jest.fn()}
        />,
      ),
    );
    expect(screen.getByLabelText('Saatsiz, Eski ulaşım, Ulaşım')).toBeTruthy();
  });
});

describe('DerivedTimelineRow', () => {
  const arrival = arrivalRowFor(flightItem, detail()) as ArrivalRow;
  const checkIn = stayRowsForDay(
    [
      {
        id: 'stay',
        name: 'Hotel Astoria',
        timezone: BUD,
        check_in_date: '2026-05-02',
        check_in_time: '15:00',
        check_out_date: '2026-05-04',
        check_out_time: null,
      },
    ],
    '2026-05-02' as IsoDate,
  ).rows[0] as StayRow;

  it('arrival: reads "Varış, önceki günden", opens the transport, has no actions and no drag', () => {
    const onPress = jest.fn();
    render(wrap(<DerivedTimelineRow row={arrival} onPress={onPress} />));
    const row = screen.getByRole('button', { name: /^Varış, önceki günden:/ });
    expect(row.props.accessibilityHint).toBe('Ulaşım ayrıntılarını açar');
    expect(row.props.accessibilityActions).toBeUndefined();
    expect(row.props.onLongPress).toBeUndefined();
    expect(row.props.accessibilityLabel).toContain('ertesi gün');
    expect(screen.getByText('Varış')).toBeTruthy();
    expect(screen.getByText('IST → BUD')).toBeTruthy();
    expect(screen.getByText('+1 gün')).toBeTruthy();
    expect(screen.getByText(/1 May Cum kalktı · Turkish Airlines TK1035/)).toBeTruthy();
    fireEvent.press(row);
    expect(onPress).toHaveBeenCalledWith(arrival);
  });

  it('arrival: shows a copy button when the transport has a booking code', () => {
    render(
      wrap(
        <DerivedTimelineRow
          row={arrival}
          extras={{ bookingRef: 'ABC123', address: null }}
          onPress={jest.fn()}
        />,
      ),
    );
    expect(screen.getByRole('button', { name: 'Rezervasyon kodunu kopyala' })).toBeTruthy();
  });

  it('check-in: derived row with name, time, address and no actions', () => {
    const onPress = jest.fn();
    render(
      wrap(
        <DerivedTimelineRow
          row={checkIn}
          extras={{ bookingRef: null, address: 'Váci utca 12' }}
          onPress={onPress}
        />,
      ),
    );
    const row = screen.getByRole('button', { name: 'Giriş, Hotel Astoria, saat 15:00' });
    expect(row.props.accessibilityActions).toBeUndefined();
    expect(row.props.onLongPress).toBeUndefined();
    expect(screen.getByText('Váci utca 12')).toBeTruthy();
    expect(screen.getByText('15:00')).toBeTruthy();
    fireEvent.press(row);
    expect(onPress).toHaveBeenCalledWith(checkIn);
  });
});

describe('StayBandStrip', () => {
  it('names the stay and the night, as one button', () => {
    const onPress = jest.fn();
    const band = {
      kind: 'staying' as const,
      stayId: 's',
      name: 'Hotel Astoria',
      night: 2,
      nights: 4,
    };
    render(wrap(<StayBandStrip band={band} onPress={onPress} />));
    const strip = screen.getByRole('button', {
      name: 'Burada kalıyorsun: Hotel Astoria, 4 geceden 2. gece',
    });
    expect(screen.getByText('Gece 2/4')).toBeTruthy();
    fireEvent.press(strip);
    expect(onPress).toHaveBeenCalledWith(band);
  });
});

describe('TimelineList with derived rows', () => {
  // Untimed: moving them never contradicts the clock, so no "Saat sırası bozuluyor" prompt.
  const a = makeItem({ id: 'a', title: 'A', sort_key: 'a0' });
  const b = makeItem({ id: 'b', title: 'B', sort_key: 'a1' });
  const c = makeItem({ id: 'c', title: 'C', sort_key: 'a2' });
  const arrival = arrivalRowFor(flightItem, detail()) as ArrivalRow;
  const derived: DerivedRow = arrival;

  const stored = (item: ItineraryItem): DayRow => ({ kind: 'stored', item });
  const derivedRow = (row: DerivedRow): DayRow => ({ kind: 'derived', row });

  function renderList(rows: DayRow[], props: Partial<TimelineListProps> = {}) {
    const onReorder = jest.fn().mockResolvedValue(undefined);
    const onOpenDerived = jest.fn();
    const onReordered = jest.fn();
    render(
      wrap(
        <TimelineList
          rows={rows}
          mode="day"
          dayTz={ROME}
          onOpen={jest.fn()}
          onOpenDerived={onOpenDerived}
          onReorder={onReorder}
          onRowAction={jest.fn()}
          onReorderError={jest.fn()}
          onReordered={onReordered}
          {...props}
        />,
      ),
    );
    return { onReorder, onOpenDerived, onReordered };
  }

  const rowOf = (title: string) => screen.getByLabelText(new RegExp(`, ${title}, `));
  const act = (title: string, actionName: string) =>
    fireEvent(rowOf(title), 'accessibilityAction', { nativeEvent: { actionName } });
  const actionNames = (title: string) =>
    (rowOf(title).props.accessibilityActions as { name: string }[]).map((x) => x.name);

  it('renders the derived row in the list and opens its source on tap', () => {
    const { onOpenDerived } = renderList([stored(a), derivedRow(derived), stored(b)]);
    fireEvent.press(screen.getByRole('button', { name: /^Varış, önceki günden:/ }));
    expect(onOpenDerived).toHaveBeenCalledWith(derived);
  });

  it('move down hops over a derived row and writes neighbours among stored rows only', async () => {
    const { onReorder, onReordered } = renderList([
      stored(a),
      derivedRow(derived),
      stored(b),
      stored(c),
    ]);
    act('A', 'moveDown');
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    // The derived arrival never appears as a neighbour.
    expect(onReorder).toHaveBeenCalledWith(
      'a',
      { afterItemId: 'b', beforeItemId: 'c' },
      { clearTime: false },
    );
    // "3 öğeden 2": the derived row is not counted.
    await waitFor(() => expect(onReordered).toHaveBeenCalledWith(a, 2, 3));
  });

  it('move up hops over a derived row', async () => {
    const { onReorder } = renderList([stored(a), derivedRow(derived), stored(b), stored(c)]);
    act('B', 'moveUp');
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1));
    expect(onReorder).toHaveBeenCalledWith(
      'b',
      { afterItemId: null, beforeItemId: 'a' },
      { clearTime: false },
    );
  });

  it('first and last are judged among stored rows: no move up under a leading derived row', () => {
    renderList([
      derivedRow(derived),
      stored(a),
      stored(b),
      derivedRow({ ...arrival, rowId: 'arrival:other' }),
    ]);
    expect(actionNames('A')).not.toContain('moveUp');
    expect(actionNames('A')).toContain('moveDown');
    expect(actionNames('B')).not.toContain('moveDown');
  });

  it('derived rows expose no actions and no long-press drag', () => {
    renderList([stored(a), derivedRow(derived)]);
    const row = screen.getByRole('button', { name: /^Varış, önceki günden:/ });
    expect(row.props.accessibilityActions).toBeUndefined();
    expect(row.props.onLongPress).toBeUndefined();
  });

  it('rows keep their stored order even when a derived row has an earlier time', () => {
    renderList([stored(c), derivedRow(derived), stored(a)]);
    const labels = screen
      .getAllByLabelText(/, Aktivite/)
      .map((node) => String(node.props.accessibilityLabel));
    expect(labels[0]).toContain(', C, ');
    expect(labels[1]).toContain(', A, ');
  });

  it('renders a transport item with its detail as a transport row', () => {
    renderList([stored(flightItem)], { transportByItemId: { flight: detail() } });
    expect(screen.getByText('IST → BUD')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Uçuş,/ })).toBeTruthy();
  });
});
