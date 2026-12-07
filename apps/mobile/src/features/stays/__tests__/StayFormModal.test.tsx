/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures: the indexed days are created in this file, so they exist */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { makeDay } from '@/test-utils/itinerary-fixtures';
import { ThemeProvider } from '@/ui/theme';
import { ToastProvider } from '@/ui/components/Toast';

import { StayFormModal } from '../components/StayFormModal';
import {
  STAY_FORM_MESSAGES,
  emptyStayValues,
  nightsLabel,
  validateStayForm,
  type StayFormInput,
} from '../stay-form';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));
// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

const days = [
  makeDay('d1', '2026-05-01'),
  makeDay('d2', '2026-05-02'),
  makeDay('d3', '2026-05-03'),
  makeDay('d4', '2026-05-04'),
];

function renderForm(currentIndex = 0) {
  const onSubmit = jest.fn<Promise<void>, [StayFormInput]>().mockResolvedValue(undefined);
  const onClose = jest.fn();
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <StayFormModal
          stay={null}
          days={days}
          currentDay={days[currentIndex]!}
          defaultCurrency="TRY"
          onSubmit={onSubmit}
          onClose={onClose}
        />
      </ToastProvider>
    </ThemeProvider>,
  );
  return { onSubmit, onClose };
}

const type = (label: string | RegExp, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);

describe('StayFormModal', () => {
  it('starts with check-in on the current day, check-out the next day, and no timezone field', () => {
    renderForm();
    expect(screen.getByLabelText('Giriş günü: 1 May Cum · Gün 1')).toBeTruthy();
    expect(screen.getByLabelText('Çıkış günü: 2 May Cmt · Gün 2')).toBeTruthy();
    expect(screen.getByText('1 gece')).toBeTruthy();
    expect(screen.queryByLabelText(/saat dilimi|timezone/i)).toBeNull();
    expect(screen.getByText('Yeni konaklama')).toBeTruthy();
  });

  it('enables Kaydet only once the stay has a name', () => {
    renderForm();
    const save = () => screen.getByRole('button', { name: 'Kaydet' });
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    type('Ad', 'Hotel Astoria');
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('shows no name error on open or when an untouched field loses focus, only after editing', () => {
    renderForm();
    expect(screen.queryByText(STAY_FORM_MESSAGES.nameRequired)).toBeNull();
    fireEvent(screen.getByLabelText('Ad'), 'blur');
    expect(screen.queryByText(STAY_FORM_MESSAGES.nameRequired)).toBeNull();
    type('Ad', 'H');
    type('Ad', '');
    expect(screen.getByText(STAY_FORM_MESSAGES.nameRequired)).toBeTruthy();
  });

  it('submits dates, optional times, cost in minor units and no zone', async () => {
    const { onSubmit } = renderForm();
    type('Ad', 'Hotel Astoria');
    type('Adres', 'Váci utca 12');
    type('Giriş saati (SS:dd)', '1500');
    type('Toplam ücret', '480');
    type('Rezervasyon kodu', 'HX42');
    fireEvent.press(screen.getByLabelText(/^Çıkış günü/));
    fireEvent.press(screen.getByRole('button', { name: 'Gün 4 · 4 May Pzt' }));
    expect(screen.getByText('3 gece')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Hotel Astoria',
      address: 'Váci utca 12',
      checkInDate: '2026-05-01',
      checkInTime: '15:00',
      checkOutDate: '2026-05-04',
      checkOutTime: null,
      bookingRef: 'HX42',
      bookingUrl: null,
      costMinor: 48000,
      costCurrency: 'TRY',
    });
  });

  it('disables check-out days on or before check-in with a reason', () => {
    renderForm(1);
    fireEvent.press(screen.getByLabelText(/^Çıkış günü/));
    const first = screen.getByRole('button', { name: /^Gün 1 · 1 May Cum, Girişten sonra olmalı/ });
    expect(first.props.accessibilityState).toMatchObject({ disabled: true });
    const same = screen.getByRole('button', { name: /^Gün 2 · 2 May Cmt, Girişten sonra olmalı/ });
    expect(same.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Gün 3 · 3 May Paz' })).toBeTruthy();
  });

  it('on the last trip day there is no check-out yet: asks for one and does not submit', async () => {
    const { onSubmit } = renderForm(3);
    type('Ad', 'Hotel Astoria');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(STAY_FORM_MESSAGES.noCheckOut)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the Turkish time and URL errors and does not submit', async () => {
    const { onSubmit } = renderForm();
    type('Ad', 'Hotel Astoria');
    type('Giriş saati (SS:dd)', '2560');
    type('Rezervasyon bağlantısı', 'ftp://x');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(STAY_FORM_MESSAGES.timeRange)).toBeTruthy();
    expect(screen.getByText(STAY_FORM_MESSAGES.url)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps the form open when the save fails', async () => {
    const onSubmit = jest.fn().mockRejectedValue(new Error('disk'));
    render(
      <ThemeProvider scheme="light">
        <ToastProvider>
          <StayFormModal
            stay={null}
            days={days}
            currentDay={days[0]!}
            defaultCurrency="TRY"
            onSubmit={onSubmit}
            onClose={jest.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );
    type('Ad', 'Hotel Astoria');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Kaydedilemedi. Tekrar dene.')).toBeTruthy();
  });
});

describe('validateStayForm', () => {
  const base = emptyStayValues({
    checkInDate: '2026-05-01',
    checkOutDate: '2026-05-03',
    defaultCurrency: 'TRY',
  });
  const bounds = { start: '2026-05-01', end: '2026-05-04' };

  it('rejects dates outside the trip with the data-layer message', () => {
    const early = validateStayForm({ ...base, name: 'H', checkInDate: '2026-04-30' }, bounds);
    expect(early.errors.checkInDate).toBe(STAY_FORM_MESSAGES.outsideTrip);
    const late = validateStayForm({ ...base, name: 'H', checkOutDate: '2026-05-05' }, bounds);
    expect(late.errors.checkOutDate).toBe(STAY_FORM_MESSAGES.outsideTrip);
  });

  it('rejects a same-day or reversed stay', () => {
    const result = validateStayForm({ ...base, name: 'H', checkOutDate: '2026-05-01' }, bounds);
    expect(result.errors.checkOutDate).toBe(STAY_FORM_MESSAGES.nights);
    expect(result.input).toBeNull();
  });

  it('counts nights', () => {
    expect(nightsLabel('2026-05-01', '2026-05-05')).toBe('4 gece');
    expect(nightsLabel('2026-05-01', '2026-05-01')).toBeNull();
    expect(nightsLabel('', '2026-05-01')).toBeNull();
  });
});
