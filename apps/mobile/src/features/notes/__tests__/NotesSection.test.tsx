import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase } from '@/features/data/schema';
import { createItem } from '@/features/itinerary/operations';
import { clearOutbox, getOutboxEntries } from '@/features/trips/outbox-repository';
import { createTrip } from '@/features/trips/trip-operations';
import { getDaysByTripId } from '@/features/trips/trip-repository';
import { createTestDb } from '@/test-utils/sqlite-test-db';
import { ToastProvider } from '@/ui';
import { ThemeProvider } from '@/ui/theme';

import { NoteEditorModal } from '../components/NoteEditorModal';
import { NotesSection } from '../components/NotesSection';
import { createNote, deleteNote } from '../operations';
import type { NoteTarget } from '../types';

let mockDb: SQLiteDatabase;
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => mockDb }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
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
let dayId: string;
let itemId: string;

const tripTarget = (): NoteTarget => ({ kind: 'trip', tripId });

function renderSection(target: NoteTarget = tripTarget(), title?: string) {
  return render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <NotesSection target={target} contextLabel="Seyahat" title={title} />
      </ToastProvider>
    </ThemeProvider>,
  );
}

/** A note that already reached the server, so later edits queue as updates instead of coalescing. */
async function seedSyncedNote(target: NoteTarget, body: string): Promise<string> {
  const id = await createNote(mockDb, { target, body });
  await clearOutbox(mockDb);
  await mockDb.runAsync('UPDATE notes SET version = 1');
  return id;
}

beforeEach(async () => {
  mockDb = createTestDb();
  await initializeDatabase(mockDb);
  tripId = await createTrip(mockDb, {
    name: 'Roma',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    primaryTimezone: 'Europe/Rome',
    destination: { name: 'Roma', countryCode: 'IT', timezone: 'Europe/Rome' },
  });
  dayId = (await getDaysByTripId(mockDb, tripId))[0]?.id ?? '';
  itemId = await createItem(mockDb, { tripId, dayId, kind: 'activity', title: 'Kolezyum' });
  await clearOutbox(mockDb);
  jest.clearAllMocks();
});

describe('NotesSection', () => {
  it('shows a skeleton first, then the empty line with an add button', async () => {
    renderSection();
    expect(screen.getByTestId('notes-loading')).toBeTruthy();
    expect(await screen.findByText('Henüz not yok.')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Notlar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeTruthy();
  });

  it('adds a note through the editor and queues it in the outbox', async () => {
    renderSection();
    await screen.findByText('Henüz not yok.');
    fireEvent.press(screen.getByRole('button', { name: 'Not ekle' }));

    expect(await screen.findByText('Yeni not')).toBeTruthy();
    expect(screen.getByText('Seyahat')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kaydet' }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    fireEvent.changeText(screen.getByLabelText('Not'), 'Müzeler pazartesi kapalı');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));

    expect(await screen.findByText('Müzeler pazartesi kapalı')).toBeTruthy();
    expect(screen.queryByText('Yeni not')).toBeNull();
    expect(screen.getByText('Notlar (1)')).toBeTruthy();
    const entries = await getOutboxEntries(mockDb);
    expect(entries.map((entry) => [entry.entity, entry.op])).toEqual([['notes', 'create']]);
    // Never synced yet, so the card says so.
    expect(screen.getByText('Henüz eşitlenmedi')).toBeTruthy();
  });

  it('pins from the editor toggle and speaks the pinned state', async () => {
    renderSection();
    await screen.findByText('Henüz not yok.');
    fireEvent.press(screen.getByRole('button', { name: 'Not ekle' }));
    fireEvent.changeText(await screen.findByLabelText('Not'), 'Pasaport');
    fireEvent(screen.getByLabelText('Genel bakışta sabitle'), 'valueChange', true);
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));

    const card = await screen.findByLabelText(/^Pasaport\. Sabitlenmiş/);
    expect(card).toBeTruthy();
  });

  it('opens the editor prefilled, deletes after confirmation', async () => {
    await seedSyncedNote(tripTarget(), 'Eski not');
    renderSection();
    fireEvent.press(await screen.findByRole('button', { name: /^Eski not/ }));

    expect(await screen.findByText('Notu düzenle')).toBeTruthy();
    expect(screen.getByLabelText('Not').props.value).toBe('Eski not');

    fireEvent.press(screen.getByRole('button', { name: 'Sil' }));
    expect(await screen.findByText('Not silinsin mi?')).toBeTruthy();
    fireEvent.press(screen.getAllByRole('button', { name: 'Sil' }).at(-1) as never);

    expect(await screen.findByText('Henüz not yok.')).toBeTruthy();
    const ops = (await getOutboxEntries(mockDb)).map((entry) => entry.op);
    expect(ops).toContain('delete');
  });

  it('asks before discarding unsaved text', async () => {
    renderSection();
    await screen.findByText('Henüz not yok.');
    fireEvent.press(screen.getByRole('button', { name: 'Not ekle' }));
    fireEvent.changeText(await screen.findByLabelText('Not'), 'yarım kalan');
    fireEvent.press(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByText('Değişiklikler kaydedilmedi. Çıkılsın mı?')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    await waitFor(() => expect(screen.queryByText('Yeni not')).toBeNull());
    expect(await getOutboxEntries(mockDb)).toHaveLength(0);
  });

  it('shows the character counter only after 9 000 characters', async () => {
    renderSection();
    await screen.findByText('Henüz not yok.');
    fireEvent.press(screen.getByRole('button', { name: 'Not ekle' }));
    const field = await screen.findByLabelText('Not');
    fireEvent.changeText(field, 'a'.repeat(8999));
    expect(screen.queryByText(/\/ 10\.000/)).toBeNull();
    fireEvent.changeText(field, 'a'.repeat(9000));
    expect(screen.getByText('9.000 / 10.000')).toBeTruthy();
    expect(screen.getByLabelText('Not').props.maxLength).toBe(10000);
  });

  it('long-press opens copy and pin; copying toasts, pinning writes the flag', async () => {
    await seedSyncedNote(tripTarget(), 'Wifi şifresi 1234');
    renderSection();
    const card = await screen.findByRole('button', { name: /^Wifi şifresi 1234/ });

    fireEvent(card, 'longPress');
    fireEvent.press(await screen.findByRole('button', { name: 'Kopyala' }));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Wifi şifresi 1234');
    expect(await screen.findByText('Not kopyalandı')).toBeTruthy();

    fireEvent(screen.getByRole('button', { name: /^Wifi şifresi 1234/ }), 'longPress');
    fireEvent.press(await screen.findByRole('button', { name: 'Sabitle' }));
    expect(await screen.findByLabelText(/Sabitlenmiş/)).toBeTruthy();
    const updates = (await getOutboxEntries(mockDb)).filter((entry) => entry.op === 'update');
    expect(updates.map((entry) => JSON.parse(entry.patch))).toEqual([{ pinned: true }]);
  });

  it('makes links and phone numbers tappable without changing the text', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await createNote(mockDb, {
      target: tripTarget(),
      body: 'Rezervasyon https://example.com/r?id=1 ve +90 532 123 45 67',
    });
    renderSection();
    await screen.findByRole('button', { name: /^Rezervasyon/ });

    fireEvent.press(screen.getByText('https://example.com/r?id=1'));
    expect(open).toHaveBeenCalledWith('https://example.com/r?id=1');
    fireEvent.press(screen.getByText('+90 532 123 45 67'));
    expect(open).toHaveBeenCalledWith('tel:+905321234567');
  });

  it('shows the section error with a retry that reads again', async () => {
    const real = mockDb;
    let failing = true;
    mockDb = {
      ...real,
      getAllAsync: (...args: unknown[]) =>
        failing
          ? Promise.reject(new Error('boom'))
          : (real.getAllAsync as (...a: unknown[]) => Promise<unknown>)(...args),
    } as unknown as SQLiteDatabase;
    renderSection();
    expect(await screen.findByText('Notlar yüklenemedi.')).toBeTruthy();
    failing = false;
    fireEvent.press(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Henüz not yok.')).toBeTruthy();
  });

  it('attaches item notes to their item', async () => {
    renderSection({ kind: 'item', itemId });
    await screen.findByText('Henüz not yok.');
    fireEvent.press(screen.getByRole('button', { name: 'Not ekle' }));
    fireEvent.changeText(await screen.findByLabelText('Not'), 'Bilet cebimde');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByText('Bilet cebimde');
    const entry = (await getOutboxEntries(mockDb))[0];
    expect(JSON.parse(entry?.patch ?? '{}')).toMatchObject({
      item_id: itemId,
      body: 'Bilet cebimde',
    });
    expect(dayId).not.toBe('');
  });
});

describe('NoteEditorModal remote changes', () => {
  it('closes with a toast when the note is deleted elsewhere while open', async () => {
    const noteId = await createNote(mockDb, { target: tripTarget(), body: 'Silinecek' });
    const onClose = jest.fn();
    render(
      <ThemeProvider scheme="light">
        <ToastProvider>
          <NoteEditorModal
            mode={{ kind: 'edit', noteId }}
            contextLabel="Seyahat"
            onClose={onClose}
          />
        </ToastProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByText('Notu düzenle')).toBeTruthy();

    await act(async () => {
      await deleteNote(mockDb, noteId);
    });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await screen.findByText('Bu not başka bir cihazda silindi.')).toBeTruthy();
  });

  it('explains when the item the note belongs to is gone', async () => {
    const noteId = await createNote(mockDb, { target: { kind: 'item', itemId }, body: 'Not' });
    const onClose = jest.fn();
    render(
      <ThemeProvider scheme="light">
        <ToastProvider>
          <NoteEditorModal
            mode={{ kind: 'edit', noteId }}
            contextLabel="Kolezyum"
            onClose={onClose}
          />
        </ToastProvider>
      </ThemeProvider>,
    );
    await screen.findByText('Notu düzenle');
    await act(async () => {
      await mockDb.runAsync(
        "UPDATE itinerary_items SET deleted_at = '2026-05-02T00:00:00.000Z' WHERE id = ?",
        itemId,
      );
      const { emitDataChanged } = require('@/features/data/data-events');
      emitDataChanged();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(
      await screen.findByText('Bu notun bağlı olduğu kayıt başka bir cihazda silindi.'),
    ).toBeTruthy();
  });
});

describe('NoteCard screen-reader actions', () => {
  it('offers one action per link and phone number that opens it', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await createNote(mockDb, {
      target: tripTarget(),
      body: 'Rezervasyon https://example.com/r?id=1 ve +90 532 123 45 67',
    });
    renderSection();
    const card = await screen.findByRole('button', { name: /^Rezervasyon/ });
    const actions = card.props.accessibilityActions as { name: string; label?: string }[];
    expect(actions.map((a) => a.label)).toEqual(
      expect.arrayContaining(['Bağlantıyı aç: example.com', 'Ara: +90 532 123 45 67']),
    );

    const link = actions.find((a) => a.label === 'Bağlantıyı aç: example.com');
    fireEvent(card, 'accessibilityAction', { nativeEvent: { actionName: link?.name } });
    expect(open).toHaveBeenCalledWith('https://example.com/r?id=1');
    const phone = actions.find((a) => a.label === 'Ara: +90 532 123 45 67');
    fireEvent(card, 'accessibilityAction', { nativeEvent: { actionName: phone?.name } });
    expect(open).toHaveBeenCalledWith('tel:+905321234567');
  });
});
