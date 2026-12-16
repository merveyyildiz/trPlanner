/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures: the indexed rows are created in the same test, so they exist */
import { render, screen } from '@testing-library/react-native';
import {
  arrivalRowFor,
  stayRowsForDay,
  type ArrivalRow,
  type IsoDate,
  type StayRow,
} from '@trplanner/shared';

import { activeReminderKey } from '@/features/reminders/types';
import { buildTransportRowModel } from '@/features/transport/transport-model';
import type { TransportDetail } from '@/features/transport/types';
import { makeItem, ROME, timed } from '@/test-utils/itinerary-fixtures';
import { ThemeProvider } from '@/ui/theme';
import { ToastProvider } from '@/ui/components/Toast';

import { DerivedTimelineRow } from '../components/DerivedRow';
import { TimelineList } from '../components/TimelineList';
import { TimelineRow } from '../components/TimelineRow';
import type { DayRow } from '../day-timeline';
import { buildRowViews } from '../timeline-model';

jest.mock('../components/ReorderableTimeline', () => {
  const { FlatList } = require('react-native');
  return {
    __esModule: true,
    ReorderableTimeline: ({
      data,
      renderItem,
      keyOf,
      header,
      footer,
      empty,
    }: Record<string, never>) => (
      <FlatList
        data={data}
        renderItem={({ item, index }: { item: unknown; index: number }) =>
          (renderItem as (item: unknown, index: number) => unknown)(item, index) as never
        }
        keyExtractor={keyOf}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={empty}
      />
    ),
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
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

const IST = 'Europe/Istanbul';
const BUD = 'Europe/Budapest';

const detail: TransportDetail = {
  id: 'flight',
  trip_id: 'trip-1',
  mode: 'flight',
  carrier: null,
  number: 'TK1035',
  from_name: null,
  to_name: null,
  from_code: 'IST',
  to_code: 'BUD',
  terminal: null,
  gate: null,
  platform: null,
  coach: null,
  seat: null,
  travel_class: null,
  version: 1,
  server_seq: 1,
  created_at: '',
  updated_at: '',
  deleted_at: null,
};

const flightItem = makeItem({
  id: 'flight',
  kind: 'transport',
  title: 'Uçak',
  start_local: '2026-05-01T22:30',
  start_tz: IST,
  end_local: '2026-05-02T00:40',
  end_tz: BUD,
});

// The bell is hidden from screen readers on purpose, so queries must include hidden elements.
const hidden = { includeHiddenElements: true } as const;

const wrap = (node: React.ReactNode) => (
  <ThemeProvider scheme="light">
    <ToastProvider>{node}</ToastProvider>
  </ThemeProvider>
);

function renderList(options: { keys: string[]; off?: boolean }) {
  const items = [
    timed('a', '09:00', { title: 'Kolezyum' }),
    timed('b', '12:00', { title: 'Öğle' }),
  ];
  return render(
    wrap(
      <TimelineList
        rows={items.map((item): DayRow => ({ kind: 'stored', item }))}
        mode="day"
        dayTz={ROME}
        activeReminderKeys={new Set(options.keys)}
        notificationsOff={options.off}
        onOpen={jest.fn()}
        onReorder={jest.fn().mockResolvedValue(undefined)}
        onRowAction={jest.fn()}
        onReorderError={jest.fn()}
      />,
    ),
  );
}

describe('timeline bell (S8)', () => {
  it('shows a bell only on rows with an active reminder, and says so in the row label', () => {
    renderList({ keys: [activeReminderKey('item', 'a', 'start')] });
    expect(screen.getAllByTestId('reminder-bell', hidden)).toHaveLength(1);
    expect(screen.queryByTestId('reminder-bell-off', hidden)).toBeNull();
    const withBell = screen.getByLabelText(/, Kolezyum, .*Hatırlatma kurulu\.$/);
    expect(withBell.props.accessibilityLabel).toMatch(/Hatırlatma kurulu\.$/);
    // The other row's label is untouched.
    expect(screen.getByLabelText(/, Öğle, /).props.accessibilityLabel).not.toContain('Hatırlatma');
  });

  it('shows no bell at all when no reminder is active', () => {
    renderList({ keys: [] });
    expect(screen.queryByTestId('reminder-bell', hidden)).toBeNull();
    expect(screen.queryByTestId('reminder-bell-off', hidden)).toBeNull();
  });

  it('turns into BellOff with its own sentence when notifications are off', () => {
    renderList({ keys: [activeReminderKey('item', 'a', 'start')], off: true });
    expect(screen.getAllByTestId('reminder-bell-off', hidden)).toHaveLength(1);
    expect(screen.queryByTestId('reminder-bell', hidden)).toBeNull();
    expect(screen.getByLabelText(/, Kolezyum, /).props.accessibilityLabel).toMatch(
      /Hatırlatma kurulu, bildirimler kapalı\.$/,
    );
  });

  it('is not a separate accessible element: the icon is hidden from screen readers', () => {
    renderList({ keys: [activeReminderKey('item', 'a', 'start')] });
    expect(screen.getByTestId('reminder-bell', hidden).props.accessibilityElementsHidden).toBe(
      true,
    );
  });

  it('shows on a transport row, on the badge line', () => {
    const model = buildTransportRowModel(flightItem, detail, BUD);
    render(
      wrap(
        <TimelineRow
          item={flightItem}
          view={buildRowViews([flightItem], BUD, 'day')[0]!}
          transport={model}
          mode="day"
          isFirst
          isLast
          reminderBell="on"
          onPress={jest.fn()}
        />,
      ),
    );
    expect(screen.getByTestId('reminder-bell', hidden)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hatırlatma kurulu\.$/ })).toBeTruthy();
  });

  describe('derived rows', () => {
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
    const arrival = arrivalRowFor(flightItem, detail) as ArrivalRow;

    it('check-in rows carry the bell and the label sentence', () => {
      render(wrap(<DerivedTimelineRow row={checkIn} reminderBell="on" onPress={jest.fn()} />));
      expect(screen.getByTestId('reminder-bell', hidden)).toBeTruthy();
      expect(
        screen.getByRole('button', { name: /Giriş, Hotel Astoria.*Hatırlatma kurulu\.$/ }),
      ).toBeTruthy();
    });

    it('arrival rows never show it, even if one is passed', () => {
      render(wrap(<DerivedTimelineRow row={arrival} reminderBell="on" onPress={jest.fn()} />));
      expect(screen.queryByTestId('reminder-bell', hidden)).toBeNull();
    });

    it('the list gives the stay row the bell of its own anchor only', () => {
      const rows: DayRow[] = [{ kind: 'derived', row: checkIn }];
      render(
        wrap(
          <TimelineList
            rows={rows}
            mode="day"
            dayTz={BUD}
            activeReminderKeys={new Set([activeReminderKey('stay', 'stay', 'check_out')])}
            onOpen={jest.fn()}
            onReorder={jest.fn().mockResolvedValue(undefined)}
            onRowAction={jest.fn()}
            onReorderError={jest.fn()}
          />,
        ),
      );
      // Only a check-OUT reminder is active: the check-in row stays plain.
      expect(screen.queryByTestId('reminder-bell', hidden)).toBeNull();
    });
  });
});
