import { useEffect } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createItem } from '@/features/itinerary/operations';
import { getItemById } from '@/features/itinerary/repository';
import { createStay } from '@/features/stays/operations';
import { getStayById } from '@/features/stays/repository';
import { createTransport } from '@/features/transport/operations';
import { getActiveTransport } from '@/features/transport/repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { ReminderTestProviders, reminderPlatformValue } from '@/test-utils/reminder-providers';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import { ToastProvider } from '@/ui';
import { ThemeProvider } from '@/ui/theme';

import { useReminderUi } from '../components/ReminderUiProvider';
import type { ReminderSubject } from '../subject';

let mockDb: SQLiteDatabase;
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light' },
}));

let tripId: string;
let dayId: string;

// What DayScreen does after saving a NEW record: ask the UI layer for the toast.
function Announce({ subject }: { subject: ReminderSubject | null }) {
  const ui = useReminderUi();
  useEffect(() => {
    ui.announceCreated(subject);
  }, [ui, subject]);
  return null;
}

function renderAnnounce(subject: ReminderSubject | null, permission = reminderPlatformValue()) {
  return render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <ReminderTestProviders platform={permission}>
          <Announce subject={subject} />
        </ReminderTestProviders>
      </ToastProvider>
    </ThemeProvider>,
  );
}

const reminders = async () =>
  mockDb.getAllAsync<{ anchor: string; offset_minutes: number }>(
    'SELECT anchor, offset_minutes FROM reminders WHERE deleted_at IS NULL',
  );

async function savedFlight(date: string, inTrip: string = tripId): Promise<ReminderSubject> {
  const id = await createTransport(mockDb, {
    tripId: inTrip,
    mode: 'flight',
    departureDate: date,
    departureTime: '22:30',
    departureTz: 'Europe/Istanbul',
    arrivalOffset: 1,
    arrivalTime: '00:40',
    arrivalTz: 'Europe/Budapest',
  });
  const item = await getItemById(mockDb, id);
  const detail = await getActiveTransport(mockDb, id);
  if (item === null) throw new Error('missing item');
  return { type: 'item', item, transportMode: detail?.mode ?? null };
}

beforeEach(async () => {
  mockDb = createTestDb();
  await initializeDatabase(mockDb);
  tripId = await createTrip(mockDb, {
    name: 'Viyana',
    startDate: '2099-05-12',
    endDate: '2099-05-14',
    primaryTimezone: 'Europe/Vienna',
    destination: { name: 'Viyana', countryCode: 'AT', timezone: 'Europe/Vienna' },
  });
  dayId = (await getDaysByTripId(mockDb, tripId))[0]?.id ?? '';
  jest.clearAllMocks();
});

describe('save toast of a new record (F8)', () => {
  it('offers the suggested reminder for a new timed flight and creates exactly one on tap', async () => {
    renderAnnounce(await savedFlight('2099-05-13'));
    expect(await screen.findByText('Eklendi')).toBeTruthy();
    // Nothing exists until the tap.
    expect(await reminders()).toHaveLength(0);

    fireEvent.press(screen.getByRole('button', { name: 'Kalkıştan 3 saat önce hatırlat' }));

    expect(await screen.findByText('Hatırlatma eklendi')).toBeTruthy();
    expect(await reminders()).toEqual([{ anchor: 'start', offset_minutes: 180 }]);
  });

  it('is not offered when the suggested time already passed', async () => {
    const oldTrip = await createTrip(mockDb, {
      name: 'Eski',
      startDate: '2020-05-12',
      endDate: '2020-05-14',
      primaryTimezone: 'Europe/Vienna',
      destination: { name: 'Viyana', countryCode: 'AT', timezone: 'Europe/Vienna' },
    });
    renderAnnounce(await savedFlight('2020-05-13', oldTrip));
    expect(await screen.findByText('Eklendi')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /hatırlat$/ })).toBeNull();
  });

  it('is never offered for a plain item', async () => {
    const id = await createItem(mockDb, {
      tripId,
      dayId,
      kind: 'meal',
      title: 'Akşam yemeği',
      startLocal: '2099-05-12T19:30',
    });
    const item = await getItemById(mockDb, id);
    if (item === null) throw new Error('missing item');
    renderAnnounce({ type: 'item', item, transportMode: null });
    expect(await screen.findByText('Eklendi')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /hatırlat$/ })).toBeNull();
  });

  it('offers a new stay the check-in suggestion', async () => {
    const id = await createStay(mockDb, {
      tripId,
      name: 'Hotel Astoria',
      checkInDate: '2099-05-12',
      checkInTime: '15:00',
      checkOutDate: '2099-05-14',
    });
    const stay = await getStayById(mockDb, id);
    if (stay === null) throw new Error('missing stay');
    renderAnnounce({ type: 'stay', stay });
    fireEvent.press(await screen.findByRole('button', { name: 'Girişten 3 saat önce hatırlat' }));
    expect(await screen.findByText('Hatırlatma eklendi')).toBeTruthy();
    expect(await reminders()).toEqual([{ anchor: 'check_in', offset_minutes: 180 }]);
  });

  it('runs the pre-prompt after the reminder is saved when permission is undetermined', async () => {
    const platform = reminderPlatformValue({ permission: 'undetermined', prePromptSeen: false });
    renderAnnounce(await savedFlight('2099-05-13'), platform);
    fireEvent.press(await screen.findByRole('button', { name: 'Kalkıştan 3 saat önce hatırlat' }));
    expect(await screen.findByText('Hatırlatmalar bildirim olarak gelsin mi?')).toBeTruthy();
    expect(screen.getByText(/Uçuşundan 3 saat önce gibi/)).toBeTruthy();
    expect(await reminders()).toHaveLength(1);
  });

  it('shows only Eklendi when there is nothing to suggest (an edit never calls this)', async () => {
    renderAnnounce(null);
    expect(await screen.findByText('Eklendi')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /hatırlat$/ })).toBeNull();
  });
});
