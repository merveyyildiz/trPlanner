import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createItem } from '@/features/itinerary/operations';
import { createNote } from '@/features/notes/operations';
import { createStay } from '@/features/stays/operations';
import { createTransport } from '@/features/transport/operations';
import { clearOutbox } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import { ToastProvider } from '@/ui';
import { ThemeProvider } from '@/ui/theme';

import { OverviewScreen } from '../components/OverviewScreen';

let mockDb: SQLiteDatabase;
let mockNow = new Date('2026-05-02T08:00:00Z');
const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
jest.mock('../use-now', () => ({ useNow: () => mockNow }));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    navigate: mockNavigate,
    push: mockPush,
    replace: mockReplace,
    back: jest.fn(),
  }),
}));
jest.mock('@/features/sync/SyncIndicator', () => ({ SyncIndicator: () => null }));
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
jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn().mockResolvedValue(true) }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));

let tripId: string;
let dayIds: string[];

function renderOverview() {
  return render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <OverviewScreen tripId={tripId} />
      </ToastProvider>
    </ThemeProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockNow = new Date('2026-05-02T08:00:00Z'); // 10:00 on day 2 in Rome
  mockDb = createTestDb();
  await initializeDatabase(mockDb);
  tripId = await createTrip(mockDb, {
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  dayIds = (await getDaysByTripId(mockDb, tripId)).map((day) => day.id);
  await clearOutbox(mockDb);
});

describe('OverviewScreen', () => {
  it('shows a skeleton while the first read runs', async () => {
    renderOverview();
    expect(screen.getByTestId('overview-skeleton')).toBeTruthy();
    expect(await screen.findByText('Sıradaki')).toBeTruthy();
    expect(screen.queryByTestId('overview-skeleton')).toBeNull();
  });

  it('first use: header, every add row and the empty lines', async () => {
    renderOverview();
    expect(await screen.findByText('Sıradaki')).toBeTruthy();

    expect(screen.getByText(/3 gün/)).toBeTruthy();
    expect(screen.getByText('Devam ediyor')).toBeTruthy();
    expect(screen.getAllByText('Roma').length).toBeGreaterThan(0);
    expect(screen.getByText('Kalan saatli plan yok.')).toBeTruthy();
    expect(screen.getByText('Henüz konaklama yok.')).toBeTruthy();
    expect(screen.getByText('Henüz ulaşım yok.')).toBeTruthy();
    // The notes section reads SQLite on its own, so it can resolve after the page sections.
    expect(await screen.findByText('Henüz not yok.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Konaklama ekle' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ulaşım ekle' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Seyahat notları' })).toBeTruthy();
    // Nothing pinned: the section is omitted, not shown empty.
    expect(screen.queryByRole('header', { name: 'Sabitlenmiş notlar' })).toBeNull();
    // The whole trip is uncovered by a stay.
    expect(screen.getByText('1–3 May arası konaklama yok')).toBeTruthy();
  });

  it('shows every section with data, and links into the day with the record open', async () => {
    await createStay(mockDb, {
      tripId,
      name: 'Hotel Astoria',
      checkInDate: '2026-05-01',
      checkOutDate: '2026-05-02',
      bookingRef: 'HX42',
    });
    const flightId = await createTransport(mockDb, {
      tripId,
      mode: 'flight',
      departureDate: '2026-05-02',
      departureTime: '22:30',
      departureTz: 'Europe/Istanbul',
      arrivalOffset: 1,
      arrivalTime: '00:40',
      arrivalTz: 'Europe/Rome',
      fromCode: 'IST',
      toCode: 'FCO',
      bookingRef: 'PNR777',
    });
    await createItem(mockDb, {
      tripId,
      dayId: dayIds[2] ?? null,
      kind: 'activity',
      title: 'Kolezyum',
      startLocal: '2026-05-03T09:30',
    });
    await createNote(mockDb, {
      target: { kind: 'trip', tripId },
      body: 'Pasaport kontrol',
      pinned: true,
    });
    await createNote(mockDb, {
      target: { kind: 'day', dayId: dayIds[1] ?? '' },
      body: 'Müze kapalı',
      pinned: true,
    });
    renderOverview();
    await screen.findByText('Sıradaki');

    // Stays: row, night gap line (the night of the 2nd is uncovered), add row.
    expect(screen.getByText('Hotel Astoria')).toBeTruthy();
    expect(screen.getByText('1–2 May · 1 gece')).toBeTruthy();
    expect(screen.getByText('2–3 May gecesi için konaklama yok')).toBeTruthy();
    // Transport row ordered by departure with both times.
    expect(screen.getByText('IST → FCO')).toBeTruthy();
    expect(screen.getByText(/Uçak · 2 May Cmt 22:30 → 00:40 \+1/)).toBeTruthy();
    // Two copy buttons for the two booking references (stay + flight), plus next rows.
    expect(
      screen.getAllByRole('button', { name: 'Rezervasyon kodunu kopyala' }).length,
    ).toBeGreaterThanOrEqual(2);
    // Pinned notes with their source labels.
    expect(screen.getByRole('header', { name: 'Sabitlenmiş notlar' })).toBeTruthy();
    expect(screen.getByText('Gün 2')).toBeTruthy();
    expect(screen.getAllByText('Pasaport kontrol').length).toBeGreaterThan(0);
    // Days list with today highlighted and counts.
    const day3 = screen.getByRole('button', {
      name: /^Gün 3 · 3 May Paz\. 1 öğe · 09:30'da başlıyor/,
    });
    expect(day3).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Gün 2 .*Bugün/ })).toBeTruthy();

    // Tap the flight: opens its day with the item sheet requested.
    fireEvent.press(screen.getByRole('button', { name: /Uçuş/ }));
    expect(mockNavigate).toHaveBeenCalledWith(
      `/trips/${tripId}/days/${dayIds[1]}?open=${encodeURIComponent(`item:${flightId}`)}`,
    );
  });

  it('offers the Today shortcut while ongoing and opens that day', async () => {
    renderOverview();
    const button = await screen.findByRole('button', { name: 'Bugün, gün 2' });
    fireEvent.press(button);
    expect(mockNavigate).toHaveBeenCalledWith(`/trips/${tripId}/days/${dayIds[1]}`);
  });

  it('has no Today shortcut before the trip and counts the days instead', async () => {
    mockNow = new Date('2026-04-20T08:00:00Z');
    renderOverview();
    await screen.findByText('Sıradaki');
    expect(screen.queryByRole('button', { name: /^Bugün, gün/ })).toBeNull();
    expect(screen.getByText('11 gün sonra başlıyor')).toBeTruthy();
  });

  it('says the trip is over afterwards', async () => {
    mockNow = new Date('2026-06-01T08:00:00Z');
    renderOverview();
    expect(await screen.findByText('Seyahat tamamlandı.')).toBeTruthy();
  });

  it('keeps the rest of the page when one section fails to load', async () => {
    const real = mockDb;
    mockDb = {
      ...real,
      getAllAsync: (sql: string, ...params: unknown[]) =>
        sql.includes('SELECT * FROM itinerary_items WHERE trip_id')
          ? Promise.reject(new Error('boom'))
          : (real.getAllAsync as (...a: unknown[]) => Promise<unknown>)(sql, ...params),
    } as unknown as SQLiteDatabase;
    renderOverview();
    await screen.findByText('Sıradaki');

    // Next, Ulaşım and Günler read the items; Konaklama and the notes do not.
    await waitFor(() => expect(screen.getAllByText('Bu bölüm yüklenemedi.')).toHaveLength(3));
    expect(screen.getByText('Henüz konaklama yok.')).toBeTruthy();
    expect(await screen.findByText('Henüz not yok.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Tekrar dene' })).toHaveLength(3);
  });

  it('shows the page error with a retry when the trip cannot be read', async () => {
    const real = mockDb;
    mockDb = {
      ...real,
      getFirstAsync: () => Promise.reject(new Error('boom')),
    } as unknown as SQLiteDatabase;
    renderOverview();
    expect(await screen.findByText('Seyahat cihazdan okunamadı.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tekrar dene' })).toBeTruthy();
  });

  it('says so when the trip does not exist', async () => {
    tripId = 'missing';
    renderOverview();
    expect(await screen.findByText('Seyahat bulunamadı')).toBeTruthy();
  });

  it('collapses a long trip to its first week until expanded', async () => {
    const long = await createTrip(mockDb, {
      name: 'Uzun',
      startDate: '2026-05-01',
      endDate: '2026-05-21',
      primaryTimezone: 'Europe/Rome',
      destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
    });
    tripId = long;
    renderOverview();
    await screen.findByText('Sıradaki');
    expect(screen.getAllByRole('button', { name: /^Gün \d+ ·/ })).toHaveLength(7);
    fireEvent.press(screen.getByRole('button', { name: 'Tüm günler (21)' }));
    expect(screen.getAllByRole('button', { name: /^Gün \d+ ·/ })).toHaveLength(21);
  });

  it('opens the stay form from Konaklama ekle, starting at the first uncovered night', async () => {
    renderOverview();
    await screen.findByText('Sıradaki');
    fireEvent.press(screen.getByRole('button', { name: 'Konaklama ekle' }));
    expect(await screen.findByText('Yeni konaklama')).toBeTruthy();
  });

  it('mentions transport, stays and notes in the delete confirmation', async () => {
    renderOverview();
    await screen.findByText('Sıradaki');
    fireEvent.press(screen.getByRole('button', { name: 'Seyahati sil' }));
    const dialog = await screen.findByText(/ulaşım, konaklama ve notlar silinecek/);
    expect(dialog).toBeTruthy();
  });
});
