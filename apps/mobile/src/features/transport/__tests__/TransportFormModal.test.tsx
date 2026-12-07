import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { makeDay, makeItem } from '@/test-utils/itinerary-fixtures';
import { ThemeProvider } from '@/ui/theme';
import { ToastProvider } from '@/ui/components/Toast';

import { TransportFormModal } from '../components/TransportFormModal';
import { TRANSPORT_FORM_MESSAGES, type TransportFormInput } from '../transport-form';
import { TRANSPORT_MESSAGES } from '../operations';
import type { TransportDetail } from '../types';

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

const day = (zone: string, date = '2026-05-01') => ({
  ...makeDay('day-1', date),
  timezone: zone,
});

type Overrides = Partial<React.ComponentProps<typeof TransportFormModal>>;

function renderForm(overrides: Overrides = {}) {
  const onSubmit = jest.fn<Promise<void>, [TransportFormInput]>().mockResolvedValue(undefined);
  const onClose = jest.fn();
  const currentDay = overrides.currentDay ?? day('Europe/Istanbul');
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <TransportFormModal
          item={null}
          detail={null}
          days={[currentDay, day('Europe/Istanbul', '2026-05-02')]}
          destinations={[]}
          currentDay={currentDay}
          defaultCurrency="TRY"
          onSubmit={onSubmit}
          onClose={onClose}
          {...overrides}
        />
      </ToastProvider>
    </ThemeProvider>,
  );
  return { onSubmit, onClose };
}

const type = (label: string | RegExp, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);
const pressMode = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
const pickCity = (fieldLabel: RegExp, query: string, resultName: string) => {
  fireEvent.press(screen.getByLabelText(fieldLabel));
  fireEvent.changeText(screen.getByLabelText('Şehir ara'), query);
  fireEvent.press(screen.getByRole('button', { name: resultName }));
};

describe('TransportFormModal: mode switch', () => {
  it('offers the six modes, defaults to Uçak and has no timezone field', () => {
    renderForm();
    for (const name of ['Uçak', 'Tren', 'Otobüs', 'Feribot', 'Araç', 'Diğer']) {
      expect(screen.getByRole('tab', { name })).toBeTruthy();
    }
    expect(screen.getByRole('tab', { name: 'Uçak' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.queryByLabelText(/saat dilimi|timezone/i)).toBeNull();
  });

  it('shows IATA codes for flights and unmounts them for buses', () => {
    renderForm();
    expect(screen.getByLabelText('Kalkış IATA kodu')).toBeTruthy();
    expect(screen.getByLabelText('Havayolu')).toBeTruthy();
    expect(screen.getByLabelText('Uçuş no')).toBeTruthy();

    pressMode('Tren');
    expect(screen.queryByLabelText('Kalkış IATA kodu')).toBeNull();
    expect(screen.getByLabelText('Kalkış kodu')).toBeTruthy();
    expect(screen.getByLabelText('Şirket')).toBeTruthy();
    expect(screen.getByLabelText('Tren no')).toBeTruthy();

    pressMode('Otobüs');
    expect(screen.queryByLabelText('Kalkış kodu')).toBeNull();
    expect(screen.getByLabelText('Kalkış otogar / durak')).toBeTruthy();
    expect(screen.getByLabelText('Koltuk')).toBeTruthy();

    pressMode('Araç');
    expect(screen.queryByLabelText('Koltuk')).toBeNull();
    expect(screen.queryByLabelText('Sefer no')).toBeNull();
    expect(screen.getByLabelText('Kalkış yer')).toBeTruthy();
  });

  it('keeps the rarely used fields collapsed until asked, per mode', () => {
    renderForm();
    expect(screen.queryByLabelText('Terminal')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Diğer ayrıntılar' });
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    fireEvent.press(toggle);
    expect(screen.getByLabelText('Terminal')).toBeTruthy();
    expect(screen.getByLabelText('Kapı')).toBeTruthy();
    pressMode('Tren');
    expect(screen.queryByLabelText('Terminal')).toBeNull();
    expect(screen.getByLabelText('Peron')).toBeTruthy();
    expect(screen.getByLabelText('Vagon')).toBeTruthy();
  });

  it('opens the group by itself when a rare field already has a value', () => {
    const item = makeItem({
      id: 't',
      kind: 'transport',
      title: 'Uçak',
      start_local: '2026-05-01T22:30',
      start_tz: 'Europe/Istanbul',
    });
    const detail: TransportDetail = {
      id: 't',
      trip_id: 'trip-1',
      mode: 'flight',
      carrier: null,
      number: null,
      from_name: null,
      to_name: null,
      from_code: null,
      to_code: null,
      terminal: '1',
      gate: null,
      platform: null,
      coach: null,
      seat: null,
      travel_class: null,
      version: 1,
      server_seq: 1,
      created_at: '',
      updated_at: '',
      deleted_at: null,
    };
    renderForm({ item, detail });
    expect(screen.getByLabelText('Terminal').props.value).toBe('1');
    expect(screen.getByText('Ulaşımı düzenle')).toBeTruthy();
  });
});

describe('TransportFormModal: arrival', () => {
  it('defaults the arrival date to the shortest non-negative duration and shows the duration', () => {
    renderForm();
    pickCity(/^Varış şehri/, 'Budapeşte', 'Budapeşte, HU');
    type('Kalkış saati (SS:dd)', '2230');
    type('Varış saati (SS:dd)', '0040');

    expect(
      screen.getByRole('radio', { name: 'Ertesi gün' }).props.accessibilityState,
    ).toMatchObject({
      selected: true,
    });
    expect(screen.getByRole('radio', { name: 'Aynı gün' }).props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(screen.getByText('Süre: 3 sa 10 dk')).toBeTruthy();
    expect(screen.getByText(/\+1 gün/)).toBeTruthy();
  });

  it('lets the user override the offset; the readout follows', () => {
    renderForm();
    type('Kalkış saati (SS:dd)', '1000');
    type('Varış saati (SS:dd)', '1200');
    expect(screen.getByText('Süre: 2 sa')).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: '2 gün sonra' }));
    expect(screen.getByText('Süre: 50 sa')).toBeTruthy();
  });

  it('shows the westbound case as valid with an info line, not an error', () => {
    renderForm({ currentDay: day('Pacific/Auckland') });
    pickCity(/^Varış şehri/, 'Honolulu', 'Honolulu, US');
    type('Kalkış saati (SS:dd)', '2100');
    type('Varış saati (SS:dd)', '0800');

    expect(screen.getByText('Süre: 9 sa')).toBeTruthy();
    expect(screen.getByText('Yerel saatle kalkıştan önce varıyor · süre 9 sa')).toBeTruthy();
    expect(screen.queryByText(TRANSPORT_MESSAGES.arrivalBeforeDeparture)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Aynı gün' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('disables the arrival time until a departure time exists', () => {
    renderForm();
    expect(screen.getByLabelText('Varış saati (SS:dd)').props.editable).toBe(false);
    type('Kalkış saati (SS:dd)', '1000');
    expect(screen.getByLabelText('Varış saati (SS:dd)').props.editable).toBe(true);
  });

  it('shows the before-departure message and refuses to submit', async () => {
    const { onSubmit } = renderForm();
    type('Kalkış saati (SS:dd)', '1000');
    type('Varış saati (SS:dd)', '0900');
    fireEvent.press(screen.getByRole('radio', { name: 'Aynı gün' }));

    expect(screen.getByText(TRANSPORT_MESSAGES.arrivalBeforeDeparture)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(screen.getAllByText(TRANSPORT_MESSAGES.arrivalBeforeDeparture).length).toBeGreaterThan(
        0,
      ),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('TransportFormModal: validation and save', () => {
  it('shows the Turkish IATA message and does not submit', async () => {
    const { onSubmit } = renderForm();
    type('Kalkış IATA kodu', 'is');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(TRANSPORT_FORM_MESSAGES.iata)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits a flight with codes uppercased, zones from the cities and the composed title', async () => {
    const { onSubmit } = renderForm();
    pickCity(/^Varış şehri/, 'Budapeşte', 'Budapeşte, HU');
    type('Kalkış saati (SS:dd)', '2230');
    type('Varış saati (SS:dd)', '0040');
    type('Kalkış IATA kodu', 'ist');
    type('Varış IATA kodu', 'bud');
    type('Koltuk', '14C');
    type('Ücret', '120,50');
    type('Rezervasyon kodu', 'ABC123');

    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'flight',
        title: 'Uçak · IST → BUD',
        departureDate: '2026-05-01',
        departureTime: '22:30',
        departureTz: 'Europe/Istanbul',
        arrivalOffset: 1,
        arrivalTime: '00:40',
        arrivalTz: 'Europe/Budapest',
        fromCode: 'IST',
        toCode: 'BUD',
        seat: '14C',
        costMinor: 12050,
        costCurrency: 'TRY',
        bookingRef: 'ABC123',
      }),
    );
  });

  it('drops values typed into fields the final mode hides', async () => {
    const { onSubmit } = renderForm();
    type('Koltuk', '14C');
    pressMode('Araç');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const input = onSubmit.mock.calls[0]?.[0];
    expect(input?.mode).toBe('car');
    expect(input?.seat).toBeUndefined();
  });

  it('saves with nothing but a mode (untimed transport)', async () => {
    const { onSubmit } = renderForm();
    pressMode('Tren');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      mode: 'train',
      departureTime: null,
      arrivalTime: null,
    });
  });

  it('keeps the form open and says why when the save fails', async () => {
    const onSubmit = jest.fn().mockRejectedValue(new Error('disk'));
    renderForm({ onSubmit });
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Kaydedilemedi. Tekrar dene.')).toBeTruthy();
  });

  it('asks before discarding typed changes', () => {
    const { onClose } = renderForm();
    type('Havayolu', 'THY');
    fireEvent.press(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByText('Değişiklikler kaydedilmedi. Çıkılsın mı?')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Kaydetmeden çık' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('TransportFormModal: city field', () => {
  it('explains an unlisted city and offers no raw zone input', () => {
    renderForm();
    fireEvent.press(screen.getByLabelText(/^Varış şehri/));
    fireEvent.changeText(screen.getByLabelText('Şehir ara'), 'Zalakaros');
    expect(
      screen.getByText(
        '"Zalakaros" listede yok. Aynı saat dilimindeki büyük bir şehri seç (örn. Budapeşte).',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aynı şehir' })).toBeTruthy();
  });

  it('does not move the arrival city when only the departure city is picked', () => {
    renderForm({ currentDay: day('Europe/Budapest') });
    expect(screen.getByLabelText(/^Varış şehri: Budapeşte/)).toBeTruthy();
    pickCity(/^Kalkış şehri/, 'İstanbul', 'İstanbul, TR');
    expect(screen.getByLabelText(/^Kalkış şehri: İstanbul/)).toBeTruthy();
    expect(screen.getByLabelText(/^Varış şehri: Budapeşte/)).toBeTruthy();
  });

  it('"Aynı şehir" copies the departure city to the arrival', () => {
    renderForm({ currentDay: day('Europe/Budapest') });
    pickCity(/^Kalkış şehri/, 'İstanbul', 'İstanbul, TR');
    fireEvent.press(screen.getByLabelText(/^Varış şehri/));
    fireEvent.press(screen.getByRole('button', { name: 'Aynı şehir' }));
    expect(screen.getByLabelText(/^Varış şehri: İstanbul/)).toBeTruthy();
  });
});
