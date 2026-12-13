import { fireEvent, render, screen } from '@testing-library/react-native';

import type { MealDetail } from '@/features/meals/types';
import { makeItem, ROME } from '@/test-utils/itinerary-fixtures';
import { ToastProvider } from '@/ui/components/Toast';
import { ThemeProvider } from '@/ui/theme';

import { TimelineRow } from '../components/TimelineRow';
import { buildRowViews } from '../timeline-model';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn().mockResolvedValue(true) }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));

const detail = (extra: Partial<MealDetail> = {}): MealDetail => ({
  id: 'm',
  trip_id: 'trip-1',
  meal_type: 'dinner',
  party_size: 4,
  website: 'https://www.cafecentral.at/menu',
  version: 1,
  server_seq: 1,
  created_at: '',
  updated_at: '',
  deleted_at: null,
  ...extra,
});

function renderRow(meal: MealDetail | null, bookingRef: string | null = null) {
  const item = makeItem({
    id: 'm',
    kind: 'meal',
    title: 'Café Central',
    start_local: '2026-05-01T20:00',
    start_tz: ROME,
    booking_ref: bookingRef,
    cost_minor: 12000,
    cost_currency: 'EUR',
  });
  const view = buildRowViews([item], ROME, 'day')[0];
  if (view === undefined) throw new Error('no view');
  const onAction = jest.fn();
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <TimelineRow
          item={item}
          view={view}
          meal={meal}
          mode="day"
          isFirst
          isLast
          onPress={jest.fn()}
          onAction={onAction}
        />
      </ToastProvider>
    </ThemeProvider>,
  );
  return onAction;
}

describe('meal timeline row', () => {
  it('shows the meal type, party size and website host', () => {
    renderRow(detail());
    expect(screen.getByText('Akşam yemeği')).toBeTruthy();
    expect(screen.getByText('4 kişi')).toBeTruthy();
    expect(screen.getByText('cafecentral.at')).toBeTruthy();
    expect(screen.getByText('Café Central')).toBeTruthy();
  });

  it('speaks type and party size in the row label', () => {
    renderRow(detail());
    const row = screen.getByRole('button', { name: /Café Central/ });
    expect(row.props.accessibilityLabel).toMatch(/Akşam yemeği, 4 kişi$/);
  });

  it('falls back to the generic badge when the detail is missing', () => {
    renderRow(null);
    expect(screen.getByText('Yeme & içme')).toBeTruthy();
    expect(screen.queryByText('4 kişi')).toBeNull();
  });

  it('offers a copy button and a copy action only when there is a booking reference', () => {
    renderRow(detail(), 'ABC123');
    expect(screen.getByText('Rezervasyon ABC123')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Rezervasyon kodunu kopyala' })).toBeTruthy();
    const row = screen.getByRole('button', { name: /Café Central/ });
    expect(row.props.accessibilityActions.map((action: { name: string }) => action.name)).toContain(
      'copyRef',
    );
    fireEvent.press(screen.getByRole('button', { name: 'Rezervasyon kodunu kopyala' }));
  });

  it('has no copy button without a booking reference', () => {
    renderRow(detail());
    expect(screen.queryByRole('button', { name: 'Rezervasyon kodunu kopyala' })).toBeNull();
  });
});
