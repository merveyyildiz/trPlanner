import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { ItemDetailSheet } from '@/features/itinerary/components/ItemDetailSheet';
import { getItemById } from '@/features/itinerary/repository';
import { createMeal } from '@/features/meals/operations';
import { createNote } from '@/features/notes/operations';
import { StayDetailSheet } from '@/features/stays/components/StayDetailSheet';
import { createStay } from '@/features/stays/operations';
import { getStayById } from '@/features/stays/repository';
import { TransportDetailSheet } from '@/features/transport/components/TransportDetailSheet';
import { createTransport } from '@/features/transport/operations';
import { getActiveTransport } from '@/features/transport/repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { ReminderTestProviders } from '@/test-utils/reminder-providers';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import { ToastProvider } from '@/ui';
import { ThemeProvider } from '@/ui/theme';

let mockDb: SQLiteDatabase;
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));
// Documents need the file store provider and native file modules; they are tested on their own.
jest.mock('@/features/documents/components/DocumentsSection', () => ({
  DocumentsSection: () => null,
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn().mockResolvedValue(true) }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));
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

let tripId: string;
let dayId: string;

const wrap = (node: React.ReactNode) =>
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <ReminderTestProviders>{node}</ReminderTestProviders>
      </ToastProvider>
    </ThemeProvider>,
  );

beforeEach(async () => {
  mockDb = createTestDb();
  await initializeDatabase(mockDb);
  tripId = await createTrip(mockDb, {
    name: 'Viyana',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    primaryTimezone: 'Europe/Vienna',
    destination: { name: 'Viyana', countryCode: 'AT', timezone: 'Europe/Vienna' },
  });
  dayId = (await getDaysByTripId(mockDb, tripId))[0]?.id ?? '';
});

describe('item detail sheet', () => {
  it('shows the meal detail and the item notes', async () => {
    const id = await createMeal(mockDb, {
      tripId,
      dayId,
      title: 'Café Central',
      startLocal: '2026-05-01T20:00',
      mealType: 'dinner',
      partySize: 4,
      website: 'https://www.cafecentral.at/menu',
    });
    await createNote(mockDb, { target: { kind: 'item', itemId: id }, body: 'Pencere kenarı iste' });
    const item = await getItemById(mockDb, id);
    if (item === null) throw new Error('missing item');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

    wrap(
      <ItemDetailSheet
        itemId={id}
        siblings={[item]}
        mode="day"
        dayTz="Europe/Vienna"
        showZone={false}
        onClose={jest.fn()}
        onEdit={jest.fn()}
        onMoveToDay={jest.fn()}
        onMoveToIdeas={jest.fn()}
        onPlaceByTime={jest.fn()}
        onAddTime={jest.fn()}
        onDelete={jest.fn()}
      />,
    );

    expect(await screen.findByText('Akşam yemeği')).toBeTruthy();
    expect(screen.getByText('4 kişi')).toBeTruthy();
    expect(await screen.findByText('Pencere kenarı iste')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Notlar (1)' })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Web sitesini aç (cafecentral.at)' }));
    expect(open).toHaveBeenCalledWith('https://www.cafecentral.at/menu');
  });
});

describe('stay and transport sheets', () => {
  it('stay sheet has the notes section for its stay', async () => {
    const id = await createStay(mockDb, {
      tripId,
      name: 'Hotel Astoria',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-03',
    });
    await createNote(mockDb, { target: { kind: 'stay', stayId: id }, body: 'Geç giriş' });
    const stay = await getStayById(mockDb, id);
    if (stay === null) throw new Error('missing stay');
    wrap(
      <StayDetailSheet
        stay={stay}
        onClose={jest.fn()}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onAddTime={jest.fn()}
      />,
    );
    expect(await screen.findByText('Geç giriş')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeTruthy();
  });

  it('transport sheet has the notes section for its item', async () => {
    const id = await createTransport(mockDb, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-01',
      departureTime: '22:30',
      departureTz: 'Europe/Istanbul',
      arrivalOffset: 1,
      arrivalTime: '00:40',
      arrivalTz: 'Europe/Vienna',
      fromCode: 'IST',
      toCode: 'VIE',
    });
    await createNote(mockDb, { target: { kind: 'item', itemId: id }, body: 'Bagaj 20 kg' });
    const item = await getItemById(mockDb, id);
    const transport = await getActiveTransport(mockDb, id);
    if (item === null) throw new Error('missing item');
    wrap(
      <TransportDetailSheet
        item={item}
        transport={transport}
        onClose={jest.fn()}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onAddTime={jest.fn()}
      />,
    );
    expect(await screen.findByText('Bagaj 20 kg')).toBeTruthy();
  });
});
