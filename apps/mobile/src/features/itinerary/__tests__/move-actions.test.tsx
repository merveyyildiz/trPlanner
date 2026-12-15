/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures: the indexed rows are created in the same test, so they exist */
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { clearOutbox } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import type { TripDay } from '@/features/trips/trip-types';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import { ThemeProvider } from '@/ui/theme';

import { DayPickerSheet, type MoveTarget } from '../components/DayPickerSheet';
import { moveItemWithUndo, type MoveToasts } from '../move-actions';
import { createItem } from '../operations';
import { getIdeasByTripId, getItemById, getItemsByDayId } from '../repository';
import { neighboursOf } from '../timeline-model';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));
// The native sheet is a native Modal with animation; behaviour under test is what the sheet contains.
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

let db: SQLiteDatabase;
let tripId: string;
let days: TripDay[];

beforeEach(async () => {
  db = createTestDb();
  await initializeDatabase(db);
  tripId = await createTrip(db, {
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  days = await getDaysByTripId(db, tripId);
  await clearOutbox(db);
});

const add = (title: string, dayId: string | null, startLocal?: string): Promise<string> =>
  createItem(db, { tripId, dayId, kind: 'activity', title, startLocal });

function fakeToast() {
  const shown: Parameters<MoveToasts['show']>[0][] = [];
  return { toast: { show: (options) => shown.push(options) } as MoveToasts, shown };
}

async function until(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('condition not reached');
}

describe('moveItemWithUndo', () => {
  it('moves to another day keeping HH:mm, toasts with Geri al, and undo restores day, time and slot', async () => {
    const [d1, d2] = days as [TripDay, TripDay];
    await add('Önce', d1.id);
    const movedId = await add('Gezi', d1.id, '2026-05-01T09:30');
    await add('Sonra', d1.id);
    const item = (await getItemById(db, movedId))!;
    const neighbours = neighboursOf(await getItemsByDayId(db, d1.id), movedId);
    const { toast, shown } = fakeToast();

    await moveItemWithUndo(db, toast, item, neighbours, { kind: 'day', day: d2, dayNumber: 2 });

    const moved = (await getItemById(db, movedId))!;
    expect(moved.day_id).toBe(d2.id);
    expect(moved.start_local).toBe('2026-05-02T09:30');
    expect(shown[0]?.message).toContain('Gezi taşındı');
    expect(shown[0]?.action?.label).toBe('Geri al');

    shown[0]?.action?.onPress();
    await until(async () => (await getItemById(db, movedId))?.day_id === d1.id);
    await until(
      async () =>
        (await getItemsByDayId(db, d1.id)).map((row) => row.title).join() === 'Önce,Gezi,Sonra',
    );
    expect((await getItemById(db, movedId))?.start_local).toBe('2026-05-01T09:30');
  });

  it('moves to Fikirler and undo brings the item and its original time back', async () => {
    const [d1] = days as [TripDay];
    const id = await add('Gezi', d1.id, '2026-05-01T09:30');
    const item = (await getItemById(db, id))!;
    const { toast, shown } = fakeToast();

    await moveItemWithUndo(db, toast, item, neighboursOf([item], id), { kind: 'ideas' });
    expect((await getIdeasByTripId(db, tripId)).map((row) => row.id)).toEqual([id]);
    expect(shown[0]?.message).toContain('Fikirlere');

    shown[0]?.action?.onPress();
    await until(async () => (await getItemById(db, id))?.day_id === d1.id);
  });

  it('undo from an idea returns to ideas with the time it had', async () => {
    const [, d2] = days as [TripDay, TripDay];
    const id = await add('Fikir', null, '2026-05-01T09:30');
    const item = (await getItemById(db, id))!;
    const { toast, shown } = fakeToast();

    await moveItemWithUndo(db, toast, item, neighboursOf([item], id), {
      kind: 'day',
      day: d2,
      dayNumber: 2,
    });
    expect((await getItemById(db, id))?.day_id).toBe(d2.id);

    shown[0]?.action?.onPress();
    await until(async () => (await getItemById(db, id))?.day_id === null);
    await until(async () => (await getItemById(db, id))?.start_local === '2026-05-01T09:30');
  });

  it('undo of an idea moved onto a Tokyo day brings back Europe/Rome, not Asia/Tokyo', async () => {
    const [, d2] = days as [TripDay, TripDay];
    await db.runAsync("UPDATE trip_days SET timezone = 'Asia/Tokyo' WHERE id = ?", d2.id);
    const tokyoDay = { ...d2, timezone: 'Asia/Tokyo' };
    const id = await add('Akşam yemeği', null, '2026-05-01T19:00');
    const item = (await getItemById(db, id))!;
    expect(item.start_tz).toBe('Europe/Rome');
    const { toast, shown } = fakeToast();

    await moveItemWithUndo(db, toast, item, neighboursOf([item], id), {
      kind: 'day',
      day: tokyoDay,
      dayNumber: 2,
    });
    expect(await getItemById(db, id)).toMatchObject({
      start_local: '2026-05-02T19:00',
      start_tz: 'Asia/Tokyo',
    });

    shown[0]?.action?.onPress();
    await until(async () => (await getItemById(db, id))?.day_id === null);
    expect(await getItemById(db, id)).toMatchObject({
      start_local: '2026-05-01T19:00',
      start_tz: 'Europe/Rome',
    });
  });

  it('tells the user when the move fails and offers no undo', async () => {
    const [d1] = days as [TripDay];
    const id = await add('Gezi', d1.id);
    const item = (await getItemById(db, id))!;
    const { toast, shown } = fakeToast();
    // Moving to the day it is already on is rejected by the operation.
    await moveItemWithUndo(db, toast, item, neighboursOf([item], id), {
      kind: 'day',
      day: d1,
      dayNumber: 1,
    });
    expect(shown).toEqual([{ message: 'Taşınamadı. Tekrar dene.' }]);
  });
});

describe('DayPickerSheet', () => {
  const renderPicker = (props: Partial<React.ComponentProps<typeof DayPickerSheet>> = {}) => {
    const onPick = jest.fn<(target: MoveTarget) => void>();
    render(
      <ThemeProvider scheme="light">
        <DayPickerSheet
          visible
          days={days}
          counts={{ byDay: { [days[0]!.id]: 3 }, ideas: 2 }}
          currentDayId={days[0]!.id}
          includeIdeas
          onPick={onPick}
          onDismiss={jest.fn()}
          {...props}
        />
      </ThemeProvider>,
    );
    return onPick;
  };

  it('lists Fikirler first, then every day, and disables the current day', () => {
    renderPicker();
    const labels = screen
      .getAllByRole('button')
      .map((node) => String(node.props.accessibilityLabel));
    expect(labels[0]).toBe('Fikirler, 2 fikir');
    expect(labels[1]).toBe('Gün 1, Şu an bu günde');
    expect(labels[2]).toContain('Gün 2, 2 May');
    expect(screen.getByLabelText('Gün 1, Şu an bu günde').props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it('picks a day or Fikirler', () => {
    const onPick = renderPicker();
    fireEvent.press(screen.getByLabelText(/^Gün 3,/));
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'day', dayNumber: 3 }));
    fireEvent.press(screen.getByLabelText('Fikirler, 2 fikir'));
    expect(onPick).toHaveBeenLastCalledWith({ kind: 'ideas' });
  });

  it('omits Fikirler when the item is already an idea', () => {
    renderPicker({ currentDayId: null, includeIdeas: false });
    expect(screen.queryByLabelText(/^Fikirler/)).toBeNull();
  });
});

// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
