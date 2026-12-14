import { render, screen } from '@testing-library/react-native';

import { ThemeProvider, ToastProvider } from '@/ui';

import { ExpenseFormModal } from '../components/ExpenseFormModal';
import type { LinkOption } from '../link-options';

// The data hooks are replaced so the test controls what has "loaded"; the seeding of the form's
// defaults is what is under test.
const mockLinks = { options: [] as LinkOption[], loading: false };
const mockExpenses = { list: [] as unknown[], loading: false };

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => ({}) }));
jest.mock('@/features/trips/use-trips', () => ({
  useTripDetail: () => ({
    trip: { id: 't', primary_timezone: 'Europe/Budapest' },
    days: [{ id: 'd1', date: '2000-01-01' }],
  }),
}));
jest.mock('../link-options', () => ({
  ...jest.requireActual('../link-options'),
  useLinkOptions: () => ({
    options: mockLinks.options,
    loading: mockLinks.loading,
    error: null,
    refresh: jest.fn(),
  }),
}));
jest.mock('../use-expenses', () => ({
  useExpenses: () => ({
    expenses: mockExpenses.list,
    loading: mockExpenses.loading,
    error: null,
    refresh: jest.fn(),
  }),
  useBudgets: () => ({ budgets: [], effective: [], duplicates: [], loading: false }),
  useExpense: () => ({ expense: null, loading: false, error: null }),
  usePendingExpenseIds: () => new Set<string>(),
}));

const meal: LinkOption = {
  key: 'item:i1',
  target: { kind: 'item', itemId: 'i1' },
  title: 'Café Central',
  section: 'Gün 1',
  sectionOrder: 11,
  date: '2000-01-01',
  category: 'food',
  costMinor: 4500,
  costCurrency: 'EUR',
  searchText: 'cafe central',
};

const hufExpense = { id: 'e0', currency: 'HUF', created_at: '2026-05-01T10:00:00.000Z' };

function renderForm(link: LinkOption | null) {
  return render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <ExpenseFormModal
          mode={{ kind: 'create', tripId: 't', link: link?.target ?? null }}
          contextLabel={link === null ? undefined : `${link.title} için`}
          onClose={jest.fn()}
        />
      </ToastProvider>
    </ThemeProvider>,
  );
}

const currencyValue = (): string =>
  screen.getByLabelText('Para birimi (ISO, örn. TRY)').props.value as string;

beforeEach(() => {
  mockLinks.options = [];
  mockLinks.loading = false;
  mockExpenses.list = [];
  mockExpenses.loading = false;
});

describe('ExpenseFormModal defaults', () => {
  it('prefers the linked record planned cost over the trip latest currency', () => {
    mockLinks.options = [meal];
    mockExpenses.list = [hufExpense];
    renderForm(meal);
    expect(currencyValue()).toBe('EUR');
    expect(screen.getByLabelText('Tutar').props.value).toBe('45,00');
    expect(
      screen.getByText('Planlanan ücretten dolduruldu. Gerçekte ödediğin tutarı yaz.'),
    ).toBeTruthy();
  });

  it('follows the latest currency of the trip when nothing is linked', () => {
    mockExpenses.list = [hufExpense];
    renderForm(null);
    expect(currencyValue()).toBe('HUF');
  });

  it('falls back to TRY on a trip without expenses', () => {
    renderForm(null);
    expect(currencyValue()).toBe('TRY');
  });

  it('waits for the trip expenses before choosing a currency', () => {
    mockExpenses.loading = true;
    const view = renderForm(null);
    expect(currencyValue()).toBe('');
    mockExpenses.loading = false;
    mockExpenses.list = [hufExpense];
    view.rerender(
      <ThemeProvider scheme="light">
        <ToastProvider>
          <ExpenseFormModal mode={{ kind: 'create', tripId: 't' }} onClose={jest.fn()} />
        </ToastProvider>
      </ThemeProvider>,
    );
    expect(currencyValue()).toBe('HUF');
  });

  it('does not change the currency again after the seed', () => {
    mockExpenses.list = [hufExpense];
    const view = renderForm(null);
    mockExpenses.list = [
      hufExpense,
      { id: 'e1', currency: 'USD', created_at: '2026-06-01T10:00:00.000Z' },
    ];
    view.rerender(
      <ThemeProvider scheme="light">
        <ToastProvider>
          <ExpenseFormModal mode={{ kind: 'create', tripId: 't' }} onClose={jest.fn()} />
        </ToastProvider>
      </ThemeProvider>,
    );
    expect(currencyValue()).toBe('HUF');
  });
});
