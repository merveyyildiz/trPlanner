import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { MealDetail } from '@/features/meals/types';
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
  it('offers Aktivite, Yeme & içme and Not (not Ulaşım) and has no timezone field', () => {
    renderForm();
    expect(screen.getByRole('button', { name: 'Aktivite' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeme & içme' })).toBeTruthy();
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

describe('ItemFormModal meal fields', () => {
  function renderMeal(item: ItineraryItem | null = null, meal: MealDetail | null = null) {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(
      <ThemeProvider scheme="light">
        <ItemFormModal
          item={item}
          initialKind="meal"
          meal={meal}
          context={{ baseDate: '2026-05-01', zone: ROME }}
          defaultCurrency="EUR"
          onSubmit={onSubmit}
          onClose={jest.fn()}
        />
      </ThemeProvider>,
    );
    return onSubmit;
  }

  it('offers Yeme & içme as a kind and shows the meal fields with meal labels', () => {
    renderMeal();
    expect(screen.getByRole('button', { name: 'Yeme & içme' })).toBeTruthy();
    for (const label of ['Kahvaltı', 'Brunch', 'Öğle', 'Akşam', 'Kahve', 'Atıştırmalık', 'İçki']) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }
    expect(screen.getByLabelText('Saat / rezervasyon saati (SS:dd)')).toBeTruthy();
    expect(screen.getByLabelText('Tahmini ücret')).toBeTruthy();
    expect(screen.getByLabelText('Web sitesi')).toBeTruthy();
    expect(screen.getByLabelText('Konum')).toBeTruthy();
    expect(screen.getByLabelText('Rezervasyon kodu')).toBeTruthy();
    expect(screen.getByText('Belirtilmedi')).toBeTruthy();
    expect(screen.getByPlaceholderText('Örn. Café Central')).toBeTruthy();
  });

  it('does not show meal fields for an activity', () => {
    renderForm();
    expect(screen.queryByRole('radio', { name: 'Akşam' })).toBeNull();
    expect(screen.queryByLabelText('Web sitesi')).toBeNull();
    expect(screen.queryByLabelText('Tahmini ücret')).toBeNull();
  });

  it('selects one meal type, and tapping it again clears it', () => {
    renderMeal();
    fireEvent.press(screen.getByRole('radio', { name: 'Akşam' }));
    expect(screen.getByRole('radio', { name: 'Akşam' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
    fireEvent.press(screen.getByRole('radio', { name: 'Kahve' }));
    expect(screen.getByRole('radio', { name: 'Akşam' }).props.accessibilityState).toMatchObject({
      checked: false,
    });
    fireEvent.press(screen.getByRole('radio', { name: 'Kahve' }));
    expect(screen.getByRole('radio', { name: 'Kahve' }).props.accessibilityState).toMatchObject({
      checked: false,
    });
  });

  it('steps the party size between 1 and 30 and back to not specified', () => {
    renderMeal();
    const plus = () => screen.getByRole('button', { name: 'Kişi sayısını artır' });
    const minus = () => screen.getByRole('button', { name: 'Kişi sayısını azalt' });
    expect(minus().props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(plus());
    expect(screen.getByText('1 kişi')).toBeTruthy();
    fireEvent.press(plus());
    expect(screen.getByText('2 kişi')).toBeTruthy();
    fireEvent.press(minus());
    fireEvent.press(minus());
    expect(screen.getByText('Belirtilmedi')).toBeTruthy();
  });

  it('stops at 30', () => {
    renderMeal(makeItem({ id: 'm', kind: 'meal', title: 'Trattoria' }), {
      id: 'm',
      trip_id: 'trip-1',
      meal_type: null,
      party_size: 30,
      website: null,
    } as MealDetail);
    expect(
      screen.getByRole('button', { name: 'Kişi sayısını artır' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('submits the meal detail as the second argument', async () => {
    const onSubmit = renderMeal();
    type('Başlık', 'Café Central');
    type(/^Saat \/ rezervasyon saati/, '2000');
    fireEvent.press(screen.getByRole('radio', { name: 'Akşam' }));
    fireEvent.press(screen.getByRole('button', { name: 'Kişi sayısını artır' }));
    fireEvent.press(screen.getByRole('button', { name: 'Kişi sayısını artır' }));
    fireEvent.press(screen.getByRole('button', { name: 'Kişi sayısını artır' }));
    fireEvent.press(screen.getByRole('button', { name: 'Kişi sayısını artır' }));
    type('Web sitesi', 'https://cafecentral.at');
    type('Tahmini ücret', '120');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const [input, meal] = onSubmit.mock.calls[0] as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(input).toMatchObject({
      kind: 'meal',
      title: 'Café Central',
      startLocal: '2026-05-01T20:00',
      costMinor: 12000,
      costCurrency: 'EUR',
    });
    expect(meal).toEqual({ mealType: 'dinner', partySize: 4, website: 'https://cafecentral.at' });
  });

  it('rejects a website that is not http(s)', async () => {
    const onSubmit = renderMeal();
    type('Başlık', 'Café Central');
    type('Web sitesi', 'ftp://x');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(FORM_MESSAGES.url)).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('prefills the detail of an existing meal', () => {
    renderMeal(makeItem({ id: 'm', kind: 'meal', title: 'Trattoria' }), {
      id: 'm',
      trip_id: 'trip-1',
      meal_type: 'lunch',
      party_size: 2,
      website: 'https://t.it',
    } as MealDetail);
    expect(screen.getByRole('radio', { name: 'Öğle' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(screen.getByText('2 kişi')).toBeTruthy();
    expect(screen.getByLabelText('Web sitesi').props.value).toBe('https://t.it');
  });

  it('keeps the old one-argument call for non-meal kinds', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(
      <ThemeProvider scheme="light">
        <ItemFormModal
          item={null}
          context={{ baseDate: '2026-05-01', zone: ROME }}
          defaultCurrency="TRY"
          onSubmit={onSubmit}
          onClose={jest.fn()}
        />
      </ThemeProvider>,
    );
    type('Başlık', 'Kolezyum');
    fireEvent.press(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]).toHaveLength(1);
  });
});
