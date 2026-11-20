import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ROME, makeItem } from '@/test-utils/itinerary-fixtures';
import { ThemeProvider } from '@/ui/theme';

import { ItemFormModal } from '../components/ItemFormModal';
import { FORM_MESSAGES } from '../item-form';
import type { ItineraryItem } from '../types';

function renderForm(item: ItineraryItem | null = null, baseDate: string | null = '2026-05-01') {
  const onSubmit = jest.fn().mockResolvedValue(undefined);
  const onClose = jest.fn();
  render(
    <ThemeProvider scheme="light">
      <ItemFormModal
        item={item}
        context={{ baseDate, zone: ROME }}
        defaultCurrency="TRY"
        onSubmit={onSubmit}
        onClose={onClose}
      />
    </ThemeProvider>,
  );
  return { onSubmit, onClose };
}

const type = (label: string | RegExp, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);

describe('ItemFormModal', () => {
  it('only offers Aktivite and Not as kinds and has no timezone field', () => {
    renderForm();
    expect(screen.getByRole('button', { name: 'Aktivite' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ulaşım' })).toBeNull();
    expect(screen.queryByLabelText(/saat dilimi|timezone/i)).toBeNull();
  });

  it('disables Kaydet until there is a title', () => {
    renderForm();
    expect(screen.getByRole('button', { name: 'Kaydet' }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    type('Başlık', 'Kolezyum turu');
    expect(screen.getByRole('button', { name: 'Kaydet' }).props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('shows Turkish validation messages and does not submit', async () => {
    const { onSubmit } = renderForm();
    type('Başlık', 'Kolezyum turu');
    type(/^Başlangıç saati/, '2560');
    type('Ücret', '45');
    type(/^Para birimi/, '');
    type('Rezervasyon bağlantısı', 'ftp://x');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));

    expect(await screen.findByText(FORM_MESSAGES.timeRange)).toBeTruthy();
    expect(screen.getByText(FORM_MESSAGES.currency)).toBeTruthy();
    expect(screen.getByText(FORM_MESSAGES.url)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits wall-clock times and minor units, with no zone', async () => {
    const { onSubmit } = renderForm();
    type('Başlık', 'Kolezyum turu');
    type(/^Başlangıç saati/, '0930');
    type('Bitiş saati (SS:dd)', '1100');
    type('Ücret', '45,50');
    type(/^Para birimi/, 'EUR');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'activity',
        title: 'Kolezyum turu',
        startLocal: '2026-05-01T09:30',
        endLocal: '2026-05-01T11:00',
        costMinor: 4550,
        costCurrency: 'EUR',
      }),
    );
  });

  it('hides time fields for ideas but keeps duration', () => {
    renderForm(null, null);
    expect(screen.queryByLabelText(/^Başlangıç saati/)).toBeNull();
    expect(screen.getByLabelText('Süre (dakika)')).toBeTruthy();
  });

  it('hides cost and booking for notes', () => {
    renderForm();
    fireEvent.press(screen.getByRole('button', { name: 'Not' }));
    expect(screen.queryByLabelText('Ücret')).toBeNull();
    expect(screen.queryByLabelText('Rezervasyon kodu')).toBeNull();
  });

  it('keeps the kind read-only for a reserved kind', () => {
    renderForm(makeItem({ id: 'a', kind: 'transport', title: 'Uçuş' }));
    expect(screen.queryByRole('button', { name: 'Aktivite' })).toBeNull();
    expect(screen.getByText('Ulaşım')).toBeTruthy();
  });

  it('asks before discarding edits', () => {
    const { onClose } = renderForm();
    type('Başlık', 'x');
    fireEvent.press(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByText('Değişiklikler kaydedilmedi. Çıkılsın mı?')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes at once when nothing changed', () => {
    const { onClose } = renderForm();
    fireEvent.press(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
