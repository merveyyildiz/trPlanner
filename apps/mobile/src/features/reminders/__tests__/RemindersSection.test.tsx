import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { REMINDERS_PER_TARGET_MAX } from '@trplanner/shared';

import { emitDataChanged } from '@/features/data/data-events';
import { useDbQuery } from '@/features/data/use-db-query';
import { initializeDatabase } from '@/features/data/schema';
import { createItem, updateItem } from '@/features/itinerary/operations';
import { getItemById } from '@/features/itinerary/repository';
import { createStay } from '@/features/stays/operations';
import { getStayById } from '@/features/stays/repository';
import { createTransport } from '@/features/transport/operations';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { reminderPlatformValue, ReminderTestProviders } from '@/test-utils/reminder-providers';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import { ToastProvider } from '@/ui';
import { ThemeProvider } from '@/ui/theme';

import { REMINDER_BANNER_COPY as ReminderBannerCopy } from '../components/ReminderBanner';
import { RemindersSection } from '../components/RemindersSection';
import { createReminder } from '../operations';
import type { RemindersContextValue } from '../RemindersProvider';

let mockDb: SQLiteDatabase;
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));

// Far-future dates keep every preset in the future; the past cases use 2020.
let tripId: string;
let dayId: string;
let pastTripId: string;
let pastDayId: string;

function ItemHarness({
  itemId,
  onAddTime,
  transportMode = null,
}: {
  itemId: string;
  onAddTime: () => void;
  transportMode?: string | null;
}) {
  const query = useDbQuery((db) => getItemById(db, itemId), [itemId]);
  if (query.data === null) return null;
  return (
    <RemindersSection
      subject={{ type: 'item', item: query.data, transportMode }}
      contextLabel={query.data.title}
      onAddTime={onAddTime}
    />
  );
}

function StayHarness({ stayId }: { stayId: string }) {
  const query = useDbQuery((db) => getStayById(db, stayId), [stayId]);
  if (query.data === null) return null;
  return (
    <RemindersSection
      subject={{ type: 'stay', stay: query.data }}
      contextLabel={query.data.name}
      onAddTime={jest.fn()}
    />
  );
}

function renderNode(
  node: React.ReactNode,
  platform: RemindersContextValue = reminderPlatformValue(),
) {
  return render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <ReminderTestProviders platform={platform}>{node}</ReminderTestProviders>
      </ToastProvider>
    </ThemeProvider>,
  );
}

const reminderCount = async (): Promise<number> =>
  (
    await mockDb.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM reminders WHERE deleted_at IS NULL',
    )
  )?.n ?? 0;

const timedActivity = (): Promise<string> =>
  createItem(mockDb, {
    tripId,
    dayId,
    kind: 'activity',
    title: 'Kolezyum',
    startLocal: '2099-05-13T10:00',
  });

beforeEach(async () => {
  mockDb = createTestDb();
  await initializeDatabase(mockDb);
  tripId = await createTrip(mockDb, {
    name: 'Roma',
    startDate: '2099-05-12',
    endDate: '2099-05-14',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  dayId = (await getDaysByTripId(mockDb, tripId))[1]?.id ?? '';
  pastTripId = await createTrip(mockDb, {
    name: 'Eski',
    startDate: '2020-05-12',
    endDate: '2020-05-14',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  pastDayId = (await getDaysByTripId(mockDb, pastTripId))[1]?.id ?? '';
  await clearOutbox(mockDb);
  jest.clearAllMocks();
});

describe('empty timed event', () => {
  it('shows a skeleton, then the prompt and the presets with the suggestion first', async () => {
    const id = await timedActivity();
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    expect(await screen.findByText('Hatırlatma yok. Bir tanesini seç:')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Hatırlatmalar' })).toBeTruthy();

    const presets = screen
      .getAllByRole('button')
      .map((node) => String(node.props.accessibilityLabel))
      .filter((label) => /önce, /.test(label));
    // Every other timed item suggests 30 dk; the rest keep their order.
    expect(presets.map((label) => label.split(',')[0])).toEqual([
      '30 dk önce',
      '1 gün önce',
      '3 saat önce',
      '1 saat önce',
    ]);
    expect(presets[0]).toContain('önerilen');
    expect(screen.getAllByText('Önerilen')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Özel hatırlatma' })).toBeTruthy();
  });

  it('saves a preset on one tap: row, outbox entry, toast, nothing before the tap', async () => {
    const id = await timedActivity();
    await clearOutbox(mockDb);
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    expect(await reminderCount()).toBe(0);

    fireEvent.press(screen.getByRole('button', { name: /^3 saat önce, / }));

    expect(await screen.findByText('Hatırlatma eklendi')).toBeTruthy();
    expect(await reminderCount()).toBe(1);
    const outbox = await getOutboxEntries(mockDb);
    expect(
      outbox.filter((entry) => entry.entity === 'reminders' && entry.op === 'create'),
    ).toHaveLength(1);
    // The row shows the rule and the fire time in the event zone (07:00 Rome, 3 h before 10:00).
    expect(await screen.findByText('3 saat önce')).toBeTruthy();
    expect(screen.getByText(/13 May .* 07:00/)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Hatırlatmalar (1)' })).toBeTruthy();
  });

  it('marks an attached preset as Ekli and disables it', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 30 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    fireEvent.press(await screen.findByRole('button', { name: 'Hatırlatma ekle' }));
    const attached = screen.getByRole('button', { name: /^30 dk önce, önerilen, Ekli/ });
    expect(attached.props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('events that cannot ring', () => {
  it('an untimed item explains why and offers Saat ekle (no add button)', async () => {
    const id = await createItem(mockDb, { tripId, dayId, kind: 'activity', title: 'Fikir gün' });
    const onAddTime = jest.fn();
    renderNode(<ItemHarness itemId={id} onAddTime={onAddTime} />);
    expect(
      await screen.findByText(
        'Hatırlatma için önce bu öğeye saat ekle. Hatırlatmalar etkinlik saatinden önceye kurulur.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hatırlatma ekle' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Saat ekle' }));
    expect(onAddTime).toHaveBeenCalledTimes(1);
  });

  it('an idea cannot get a reminder and points to a day', async () => {
    const id = await createItem(mockDb, { tripId, dayId: null, kind: 'place', title: 'Colosseo' });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    expect(
      await screen.findByText(
        'Fikirlerdeki öğelere hatırlatma kurulamaz. Bir güne ve saate yerleştirince ekleyebilirsin.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Güne ekle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hatırlatma ekle' })).toBeNull();
  });

  it('keeps a reminder when the time is cleared and says nothing will ring', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 60 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    expect(await screen.findByText('1 saat önce')).toBeTruthy();

    await act(async () => {
      await updateItem(mockDb, id, { startLocal: null });
    });

    expect(await screen.findByText('Saat yok, bildirim gönderilmeyecek')).toBeTruthy();
    expect(await reminderCount()).toBe(1);
  });

  it('keeps a reminder of an item moved to Fikirler', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 60 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    await screen.findByText('1 saat önce');

    await act(async () => {
      await mockDb.runAsync('UPDATE itinerary_items SET day_id = NULL WHERE id = ?', id);
      emitDataChanged();
    });

    expect(await screen.findByText('Fikirlerde, bildirim gönderilmeyecek')).toBeTruthy();
  });

  it('a past reminder reads Geçmiş and its presets read Bu zaman geçti', async () => {
    const id = await createItem(mockDb, {
      tripId: pastTripId,
      dayId: pastDayId,
      kind: 'activity',
      title: 'Eski tur',
      startLocal: '2020-05-13T10:00',
    });
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 60 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    expect(await screen.findByText('Geçmiş, bildirim gönderilmeyecek')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Hatırlatma ekle' }));
    const past = screen.getByRole('button', { name: /^1 gün önce, Bu zaman geçti/ });
    expect(past.props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('limit of five per event', () => {
  it('disables Hatırlatma ekle, says why, and still lists and edits every row', async () => {
    const id = await timedActivity();
    for (const offset of [5, 10, 15, 20, 25]) {
      await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: offset });
    }
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    const add = await screen.findByRole('button', {
      name: `Hatırlatma ekle, devre dışı. En fazla ${REMINDERS_PER_TARGET_MAX} hatırlatma eklenebilir.`,
    });
    expect(add.props.accessibilityState).toMatchObject({ disabled: true });
    expect(
      screen.getByText('En fazla 5 hatırlatma eklenebilir. Yenisi için birini sil.'),
    ).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Hatırlatmalar (5)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Özel hatırlatma' })).toBeNull();
  });

  it('lists all rows of a target that synced past the limit', async () => {
    const id = await timedActivity();
    for (const offset of [5, 10, 15, 20, 25]) {
      await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: offset });
    }
    // A second device pushed a sixth: the server accepted it, the UI lists it and blocks more.
    await mockDb.runAsync(
      `INSERT INTO reminders (id, trip_id, item_id, stay_id, anchor, offset_minutes, enabled,
         version, server_seq, created_at, updated_at, deleted_at)
       SELECT 'sixth', trip_id, item_id, stay_id, anchor, 45, 1, 1, 99, created_at, updated_at, NULL
         FROM reminders LIMIT 1`,
    );
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    expect(await screen.findByRole('header', { name: 'Hatırlatmalar (6)' })).toBeTruthy();
  });
});

describe('stays', () => {
  it('offers Giriş / Çıkış and moves the Önerilen tag with the anchor', async () => {
    const id = await createStay(mockDb, {
      tripId,
      name: 'Hotel Astoria',
      checkInDate: '2099-05-12',
      checkInTime: '15:00',
      checkOutDate: '2099-05-14',
      checkOutTime: '11:00',
    });
    renderNode(<StayHarness stayId={id} />);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');

    const labels = (): string[] =>
      screen
        .getAllByRole('button')
        .map((node) => String(node.props.accessibilityLabel))
        .filter((label) => /önce, /.test(label));
    expect(labels()[0]).toMatch(/^3 saat önce, önerilen/);

    fireEvent.press(screen.getByRole('radio', { name: 'Çıkış' }));
    expect(labels()[0]).toMatch(/^1 saat önce, önerilen/);
  });

  it('writes the chosen anchor and prefixes the rule with it', async () => {
    const id = await createStay(mockDb, {
      tripId,
      name: 'Hotel Astoria',
      checkInDate: '2099-05-12',
      checkInTime: '15:00',
      checkOutDate: '2099-05-14',
      checkOutTime: '11:00',
    });
    renderNode(<StayHarness stayId={id} />);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    fireEvent.press(screen.getByRole('radio', { name: 'Çıkış' }));
    fireEvent.press(screen.getByRole('button', { name: /^30 dk önce, / }));
    expect(await screen.findByText('Çıkış · 30 dk önce')).toBeTruthy();
  });

  it('a missing time on the chosen anchor is explained, the other anchor stays usable', async () => {
    const id = await createStay(mockDb, {
      tripId,
      name: 'Pansiyon',
      checkInDate: '2099-05-12',
      checkOutDate: '2099-05-14',
      checkOutTime: '11:00',
    });
    renderNode(<StayHarness stayId={id} />);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    // Check-out is the only timed anchor, so the panel starts there.
    expect(screen.getByRole('button', { name: /^1 saat önce, önerilen/ })).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Giriş' }));
    expect(screen.getByText('Giriş saati yok. Hatırlatma için saat ekle.')).toBeTruthy();
  });

  it('both anchors untimed shows the stay copy', async () => {
    const id = await createStay(mockDb, {
      tripId,
      name: 'Pansiyon',
      checkInDate: '2099-05-12',
      checkOutDate: '2099-05-14',
    });
    renderNode(<StayHarness stayId={id} />);
    expect(await screen.findByText('Hatırlatma için giriş ya da çıkış saati ekle.')).toBeTruthy();
  });
});

describe('transport', () => {
  it('words the rule from the departure and suggests 3 saat for a flight', async () => {
    const id = await createTransport(mockDb, {
      tripId,
      mode: 'flight',
      departureDate: '2099-05-13',
      departureTime: '22:30',
      departureTz: 'Europe/Istanbul',
      arrivalOffset: 1,
      arrivalTime: '00:40',
      arrivalTz: 'Europe/Budapest',
      fromCode: 'IST',
      toCode: 'BUD',
    });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} transportMode="flight" />);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    fireEvent.press(screen.getByRole('button', { name: /^3 saat önce, önerilen/ }));
    expect(await screen.findByText('Kalkıştan 3 saat önce')).toBeTruthy();
    // 19:30 Istanbul; the device (Los Angeles) reads differently.
    expect(screen.getByText(/13 May .* 19:30 · .* saati/)).toBeTruthy();
    expect(screen.getByText(/^Senin saatinle /)).toBeTruthy();
  });

  it('an untimed transport asks for a departure time', async () => {
    const id = await createItem(mockDb, { tripId, dayId, kind: 'transport', title: 'Ulaşım' });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} transportMode="train" />);
    expect(await screen.findByText('Hatırlatma için kalkış saati ekle.')).toBeTruthy();
  });
});

describe('permission pre-prompt and banners', () => {
  it('saves first, then asks once per device; Devam asks the OS', async () => {
    const id = await timedActivity();
    const platform = reminderPlatformValue({ permission: 'undetermined', prePromptSeen: false });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');

    fireEvent.press(screen.getByRole('button', { name: /^1 saat önce, / }));

    expect(await screen.findByText('Hatırlatmalar bildirim olarak gelsin mi?')).toBeTruthy();
    // The reminder exists before the dialog is answered.
    expect(await reminderCount()).toBe(1);
    expect(
      screen.getByText(
        /seçtiğin zamanlarda telefonun haber versin\. Bildirimler internet olmadan da gelir\./,
      ),
    ).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Devam' }));
    await waitFor(() => expect(platform.requestPermission).toHaveBeenCalledTimes(1));
    expect(platform.markPrePromptSeen).toHaveBeenCalledTimes(1);
  });

  it('Şimdi değil does not call the OS prompt', async () => {
    const id = await timedActivity();
    const platform = reminderPlatformValue({ permission: 'undetermined', prePromptSeen: false });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    fireEvent.press(screen.getByRole('button', { name: /^1 saat önce, / }));
    await screen.findByText('Hatırlatmalar bildirim olarak gelsin mi?');
    fireEvent.press(screen.getByRole('button', { name: 'Şimdi değil' }));
    await waitFor(() => expect(platform.markPrePromptSeen).toHaveBeenCalledTimes(1));
    expect(platform.requestPermission).not.toHaveBeenCalled();
  });

  it('does not ask again once the pre-prompt was seen', async () => {
    const id = await timedActivity();
    const platform = reminderPlatformValue({ permission: 'undetermined', prePromptSeen: true });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    fireEvent.press(screen.getByRole('button', { name: /^1 saat önce, / }));
    await screen.findByText('Hatırlatma eklendi');
    expect(screen.queryByText('Hatırlatmalar bildirim olarak gelsin mi?')).toBeNull();
  });

  it('after Şimdi değil the section shows the info banner with İzin ver', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 60 });
    const platform = reminderPlatformValue({ permission: 'undetermined', prePromptSeen: true });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    expect(await screen.findByText(ReminderBannerCopy.undetermined)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'İzin ver' }));
    expect(platform.requestPermission).toHaveBeenCalled();
  });

  it('denied shows the warning banner with Ayarları aç and bell-off rows', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 60 });
    const platform = reminderPlatformValue({ permission: 'denied' });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    expect(await screen.findByText(ReminderBannerCopy.denied)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Ayarları aç' }));
    expect(platform.openSettings).toHaveBeenCalledTimes(1);
  });

  it('web shows the unsupported banner without an action, and adding still works', async () => {
    const id = await timedActivity();
    const platform = reminderPlatformValue({ permission: 'unsupported', isSupported: false });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    expect(screen.getByText(ReminderBannerCopy.web)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İzin ver' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: /^1 saat önce, / }));
    expect(await screen.findByText('Hatırlatma eklendi')).toBeTruthy();
    expect(screen.queryByText('Hatırlatmalar bildirim olarak gelsin mi?')).toBeNull();
    expect(await reminderCount()).toBe(1);
  });

  it('shows no banner before the user has engaged with reminders', async () => {
    const id = await createItem(mockDb, { tripId, dayId, kind: 'activity', title: 'Saatsiz' });
    renderNode(
      <ItemHarness itemId={id} onAddTime={jest.fn()} />,
      reminderPlatformValue({ permission: 'denied' }),
    );
    await screen.findByText(/Hatırlatma için önce bu öğeye saat ekle/);
    expect(screen.queryByText(ReminderBannerCopy.denied)).toBeNull();
  });

  it('shows the exact-alarm hint once, dismissible, and the dismissal is stored', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 60 });
    const platform = reminderPlatformValue({ exactAlarm: 'denied' });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />, platform);
    expect(await screen.findByText(ReminderBannerCopy.exact)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'İzin ver' }));
    expect(platform.requestExactAlarm).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByRole('button', { name: 'Uyarıyı kapat' }));
    expect(platform.dismissExactHint).toHaveBeenCalledTimes(1);
  });
});

describe('editor', () => {
  async function openEditor(): Promise<string> {
    const id = await timedActivity();
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    await screen.findByText('Hatırlatma yok. Bir tanesini seç:');
    fireEvent.press(screen.getByRole('button', { name: 'Özel hatırlatma' }));
    await screen.findByRole('header', { name: 'Yeni hatırlatma' });
    return id;
  }
  const save = () => screen.getByRole('button', { name: 'Kaydet' });

  it('opens on Özel süre, previews the fire time live and saves a custom offset', async () => {
    await openEditor();
    expect(screen.getByRole('radio', { name: 'Özel süre' }).props.accessibilityState).toMatchObject(
      {
        selected: true,
      },
    );
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });

    fireEvent.changeText(screen.getByLabelText('Süre'), '45');
    fireEvent.press(screen.getByRole('radio', { name: 'dk' }));
    expect(screen.getByText(/^Bildirim: 13 May .* 09:15/)).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });

    fireEvent.press(save());
    expect(await screen.findByText('45 dk önce')).toBeTruthy();
    expect(await reminderCount()).toBe(1);
  });

  it('rejects an out-of-range value with the range message and a disabled save', async () => {
    await openEditor();
    fireEvent.press(screen.getByRole('radio', { name: 'gün' }));
    fireEvent.changeText(screen.getByLabelText('Süre'), '8');
    expect(screen.getByText('0 ile 7 gün arasında bir süre gir.')).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });

    fireEvent.changeText(screen.getByLabelText('Süre'), '7');
    expect(screen.queryByText('0 ile 7 gün arasında bir süre gir.')).toBeNull();
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('strips decimals: only whole numbers reach the field', async () => {
    await openEditor();
    fireEvent.changeText(screen.getByLabelText('Süre'), '1,5');
    expect(screen.getByLabelText('Süre').props.value).toBe('15');
  });

  it('blocks a duplicate offset with an alert and a disabled save', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 180 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    fireEvent.press(await screen.findByRole('button', { name: 'Hatırlatma ekle' }));
    fireEvent.press(screen.getByRole('button', { name: 'Özel hatırlatma' }));
    await screen.findByRole('header', { name: 'Yeni hatırlatma' });

    fireEvent.press(screen.getByRole('radio', { name: '3 saat' }));
    expect(screen.getByRole('alert', { name: 'Bu hatırlatma zaten var.' })).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });

    fireEvent.press(screen.getByRole('radio', { name: '1 saat' }));
    expect(screen.queryByText('Bu hatırlatma zaten var.')).toBeNull();
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('warns that a past time is saved but will not ring', async () => {
    const id = await createItem(mockDb, {
      tripId: pastTripId,
      dayId: pastDayId,
      kind: 'activity',
      title: 'Eski tur',
      startLocal: '2020-05-13T10:00',
    });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    fireEvent.press(await screen.findByRole('button', { name: 'Özel hatırlatma' }));
    await screen.findByRole('header', { name: 'Yeni hatırlatma' });
    fireEvent.changeText(screen.getByLabelText('Süre'), '30');
    fireEvent.press(screen.getByRole('radio', { name: 'dk' }));
    expect(
      screen.getByText('Bu zaman geçti. Hatırlatma kaydedilir ama bildirim gönderilmez.'),
    ).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('edits only the offset; save enables once it changed', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 180 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    fireEvent.press(await screen.findByLabelText(/^Hatırlatma, 3 saat önce/));
    await screen.findByRole('header', { name: 'Hatırlatmayı düzenle' });
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('radio', { name: '3 saat' }).props.accessibilityState).toMatchObject({
      selected: true,
    });

    fireEvent.press(screen.getByRole('radio', { name: '1 saat' }));
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
    fireEvent.press(save());
    expect(await screen.findByText('1 saat önce')).toBeTruthy();
    expect(await reminderCount()).toBe(1);
  });

  it('deletes after a confirmation and shows the toast', async () => {
    const id = await timedActivity();
    await createReminder(mockDb, { target: { kind: 'item', itemId: id }, offsetMinutes: 180 });
    renderNode(<ItemHarness itemId={id} onAddTime={jest.fn()} />);
    fireEvent.press(await screen.findByLabelText(/^Hatırlatma, 3 saat önce/));
    await screen.findByRole('header', { name: 'Hatırlatmayı düzenle' });
    fireEvent.press(screen.getByRole('button', { name: 'Sil' }));
    expect(await screen.findByText('Hatırlatma silinsin mi?')).toBeTruthy();
    // The editor's own Sil and the dialog's Sil: the dialog renders last.
    const confirm = screen.getAllByRole('button', { name: 'Sil' });
    fireEvent.press(confirm[confirm.length - 1] as (typeof confirm)[number]);
    expect(await screen.findByText('Hatırlatma silindi')).toBeTruthy();
    expect(await reminderCount()).toBe(0);
  });
});
