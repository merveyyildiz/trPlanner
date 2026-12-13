import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { initializeDatabase } from '@/features/data/schema';
import type { FakeAdapter } from '@/features/reminders/notifications/fake-adapter';
import { replaceScheduledNotifications } from '@/features/reminders/scheduled-repository';
import { reminderPlatformValue } from '@/test-utils/reminder-providers';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import {
  RemindersContext,
  type RemindersContextValue,
} from '@/features/reminders/RemindersProvider';
import { ThemeProvider } from '@/ui/theme';

import { NotificationsDebugScreen } from '../NotificationsDebugScreen';

let mockDb: SQLiteDatabase;
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/features/reminders/notifications/notifications-adapter', () => {
  const { createFakeAdapter } = require('@/features/reminders/notifications/fake-adapter');
  return { notificationAdapter: createFakeAdapter() };
});

const adapter = (): FakeAdapter =>
  jest.requireMock('@/features/reminders/notifications/notifications-adapter')
    .notificationAdapter as FakeAdapter;

const row = (key: string, title: string) => ({
  key,
  reminder_id: 'abcdef12-0000',
  trip_id: 'trip-1',
  fire_at: '2099-05-14T04:15:00.000Z',
  title,
  body: null,
  scheduled_at: '2099-05-01T00:00:00.000Z',
});

function renderScreen(platform: RemindersContextValue) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 640 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider scheme="light">
        <RemindersContext.Provider value={platform}>
          <NotificationsDebugScreen />
        </RemindersContext.Provider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(async () => {
  mockDb = createTestDb();
  await initializeDatabase(mockDb);
  adapter().pending.clear();
  jest.clearAllMocks();
});

describe('NotificationsDebugScreen', () => {
  it('shows permission, zone, count against the limit and the scheduled list with mismatch flags', async () => {
    await replaceScheduledNotifications(mockDb, [
      row('rem:in-os-0001', 'Uçuş TK1035 · 10:15 kalkış'),
      row('rem:lost-00002', 'Hotel Astoria · giriş 15:00'),
    ]);
    await adapter().schedule({
      key: 'rem:in-os-0001',
      title: 't',
      body: 'b',
      fireAt: '2099-05-14T04:15:00.000Z',
      data: { v: 1, kind: 'reminder', reminderId: 'r', tripId: 't', target: 'item', targetId: 'i' },
    });
    await adapter().schedule({
      key: 'rem:orphan-0003',
      title: 't',
      body: 'b',
      fireAt: '2099-05-14T04:15:00.000Z',
      data: {
        v: 1,
        kind: 'reminder',
        reminderId: 'r2',
        tripId: 't',
        target: 'item',
        targetId: 'i',
      },
    });

    renderScreen(
      reminderPlatformValue({
        permission: 'granted',
        exactAlarm: 'denied',
        lastResult: {
          status: 'ok',
          permission: 'granted',
          exactAlarm: 'denied',
          desired: [],
          skipped: [
            { reminderId: '11111111-aaaa', reason: 'past' },
            { reminderId: '22222222-bbbb', reason: 'over_limit' },
          ],
          scheduled: [],
          cancelled: [],
          failed: [],
          fullReschedule: false,
          at: '2099-05-01T12:00:00.000Z',
        },
      }),
    );

    expect(await screen.findByLabelText('İzin: granted')).toBeTruthy();
    expect(screen.getByLabelText('Tam zamanlı alarm: hayır')).toBeTruthy();
    expect(screen.getByLabelText('Cihaz saat dilimi: America/Los_Angeles')).toBeTruthy();
    expect(await screen.findByLabelText('Planlı: 2 / limit 50')).toBeTruthy();
    expect(screen.getByText('Uçuş TK1035 · 10:15 kalkış')).toBeTruthy();
    // In the table but not in the OS, and the reverse.
    expect(screen.getAllByText("OS'ta yok")).toHaveLength(1);
    expect(screen.getByText('Tabloda yok')).toBeTruthy();
    expect(screen.getByText(/rem:orphan-/)).toBeTruthy();
    // Why reminders are not scheduled; `limit dışı` appears only here.
    expect(screen.getByText('11111111 · geçmiş')).toBeTruthy();
    expect(screen.getByText('22222222 · limit dışı')).toBeTruthy();
  });

  it('runs the reconcile and the 10-second test notification through the platform', async () => {
    const platform = reminderPlatformValue();
    renderScreen(platform);
    const reconcile = await screen.findByRole('button', { name: 'Şimdi uzlaştır' });
    await act(async () => {
      fireEvent.press(reconcile);
    });
    expect(platform.reconcileNow).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: '10 sn sonra test bildirimi' }));
    });
    expect(platform.scheduleTestNotification).toHaveBeenCalledWith(10);
  });

  it('cancels everything in the OS on Tümünü iptal et', async () => {
    await adapter().schedule({
      key: 'rem:x',
      title: 't',
      body: 'b',
      fireAt: '2099-05-14T04:15:00.000Z',
      data: { v: 1, kind: 'reminder', reminderId: 'r', tripId: 't', target: 'item', targetId: 'i' },
    });
    renderScreen(reminderPlatformValue());
    const cancelAll = await screen.findByRole('button', { name: 'Tümünü iptal et' });
    await act(async () => {
      fireEvent.press(cancelAll);
    });
    await screen.findByText('Planlı bildirim yok.');
    expect(adapter().pending.size).toBe(0);
  });

  it('on web says nothing is scheduled and keeps the reason list', async () => {
    renderScreen(reminderPlatformValue({ isSupported: false, permission: 'unsupported' }));
    expect(await screen.findByText("Web'de bildirim planlanmaz.")).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Planlanmayan hatırlatmalar (0)' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: '10 sn sonra test bildirimi' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('on web lists the computed notifications that cannot be scheduled', async () => {
    renderScreen(
      reminderPlatformValue({
        isSupported: false,
        permission: 'unsupported',
        lastResult: {
          status: 'unsupported',
          permission: 'unsupported',
          exactAlarm: 'not_applicable',
          desired: [
            {
              key: 'rem:r1:1',
              reminderId: 'r1',
              tripId: 't',
              targetType: 'item',
              targetId: 'i',
              anchor: 'start',
              fireAt: '2099-05-14T04:15:00.000Z',
              title: 'Termal banyo · 10:00 (Budapeşte saati)',
              body: '',
            },
          ],
          skipped: [],
          scheduled: [],
          cancelled: [],
          failed: [],
          fullReschedule: false,
          at: '2099-05-01T12:00:00.000Z',
        },
      }),
    );
    expect(
      await screen.findByRole('header', { name: 'Hesaplanan, kurulmayan bildirimler (1)' }),
    ).toBeTruthy();
    expect(screen.getByText(/Termal banyo · 10:00 \(Budapeşte saati\) · 2099-05-14/)).toBeTruthy();
  });
});
