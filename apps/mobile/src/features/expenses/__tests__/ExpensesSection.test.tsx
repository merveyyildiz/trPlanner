import { fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider, ToastProvider } from '@/ui';

import { ExpensesSection } from '../components/ExpensesSection';

const mockPush = jest.fn();
let mockRows: unknown[] = [];

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('../use-expenses', () => ({
  useExpensesForTarget: () => ({
    expenses: mockRows,
    loading: false,
    error: null,
    refresh: jest.fn(),
  }),
  useLinkedExpenseSummary: () => ({
    summary: {
      count: mockRows.length,
      totals: [{ currency: 'EUR', minor: mockRows.length * 1000 }],
    },
  }),
  usePendingExpenseIds: () => new Set<string>(),
  useConflictedExpenseIds: () => new Set<string>(),
}));
// The editor is opened from here but is not under test.
jest.mock('../components/ExpenseFormModal', () => ({ ExpenseFormModal: () => null }));

const row = (n: number) => ({
  id: `e${n}`,
  trip_id: 't',
  item_id: 'i1',
  stay_id: null,
  category: 'food',
  amount_minor: 1000,
  currency: 'EUR',
  spent_on: '2026-05-14',
  title: `Harcama ${n}`,
  note: null,
  version: 1,
  server_seq: 1,
  created_at: `2026-05-14T10:0${n}:00.000Z`,
  updated_at: `2026-05-14T10:0${n}:00.000Z`,
  deleted_at: null,
});

function renderSection(onNavigate = jest.fn()) {
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>
        <ExpensesSection
          tripId="t"
          target={{ kind: 'item', itemId: 'i1' }}
          contextLabel="Café Central"
          onNavigate={onNavigate}
        />
      </ToastProvider>
    </ThemeProvider>,
  );
  return onNavigate;
}

beforeEach(() => mockPush.mockClear());

describe('ExpensesSection', () => {
  it('says so when the record has no expenses', () => {
    mockRows = [];
    renderSection();
    expect(screen.getByText('Bu kayıt için harcama yok.')).toBeTruthy();
  });

  it('shows three mockRows and no link to the tab when there are three or fewer', () => {
    mockRows = [row(1), row(2), row(3)];
    renderSection();
    expect(screen.getByLabelText(/Harcama 3/)).toBeTruthy();
    expect(screen.queryByText(/Tümünü gör/)).toBeNull();
  });

  it('shows only the newest three and opens the tab filtered to this record', () => {
    mockRows = [row(1), row(2), row(3), row(4), row(5)];
    const onNavigate = renderSection();
    expect(screen.getByLabelText(/Harcama 5/)).toBeTruthy();
    expect(screen.queryByLabelText(/Harcama 1/)).toBeNull();
    fireEvent.press(screen.getByText('Tümünü gör (5)'));
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/trips/[tripId]/expenses',
      params: { tripId: 't', link: 'item:i1' },
    });
  });
});
