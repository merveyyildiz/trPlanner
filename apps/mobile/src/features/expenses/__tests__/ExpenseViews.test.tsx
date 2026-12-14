import { fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider } from '@/ui/theme';

import { buildCategoryView } from '../category-model';
import { CategoryView } from '../components/CategoryView';
import { ExpenseRow } from '../components/ExpenseRow';
import { TotalsHeader } from '../components/TotalsHeader';
import type { Expense } from '../types';
import type { ExpenseSummary } from '../use-expenses';

// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

function expense(over: Partial<Expense>): Expense {
  return {
    id: 'e1',
    trip_id: 't',
    item_id: null,
    stay_id: null,
    category: 'food',
    amount_minor: 4500,
    currency: 'EUR',
    spent_on: '2026-05-14',
    title: 'Café Central',
    note: null,
    version: 1,
    server_seq: 1,
    created_at: '2026-05-14T10:00:00.000Z',
    updated_at: '2026-05-14T10:00:00.000Z',
    deleted_at: null,
    ...over,
  } as Expense;
}

const wrap = (node: React.ReactElement) =>
  render(<ThemeProvider scheme="light">{node}</ThemeProvider>);

describe('TotalsHeader', () => {
  it('shows one block per currency and never a combined number', () => {
    wrap(
      <TotalsHeader
        label="Toplam harcama"
        expenses={[
          expense({ id: 'a', amount_minor: 4500 }),
          expense({ id: 'b', amount_minor: 1500 }),
          expense({ id: 'c', amount_minor: 90000, currency: 'HUF' }),
        ]}
      />,
    );
    expect(screen.getByText('60,00 €')).toBeTruthy();
    expect(screen.getByText('900,00 HUF')).toBeTruthy();
    expect(screen.getByLabelText('EUR toplamı 60,00 avro, 2 harcama')).toBeTruthy();
  });

  it('renders nothing without expenses', () => {
    wrap(<TotalsHeader label="Toplam harcama" expenses={[]} />);
    expect(screen.queryByText('Toplam harcama')).toBeNull();
  });
});

describe('ExpenseRow', () => {
  const base = { linkTitle: null, pending: false, conflicted: false, onPress: jest.fn() };

  it('is one button with a spoken label', () => {
    wrap(<ExpenseRow {...base} expense={expense({})} />);
    expect(
      screen.getByLabelText('Yeme ve içme, Café Central, 45,00 avro, 14 May 2026 Per.'),
    ).toBeTruthy();
  });

  it('says when the row is not synced yet, and when it conflicts', () => {
    const { rerender } = wrap(<ExpenseRow {...base} pending expense={expense({})} />);
    expect(screen.getByText('Henüz eşitlenmedi', { includeHiddenElements: true })).toBeTruthy();
    rerender(
      <ThemeProvider scheme="light">
        <ExpenseRow {...base} conflicted expense={expense({})} />
      </ThemeProvider>,
    );
    expect(
      screen.getByText('Çakışma var, çözmek için aç', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('opens the editor on press', () => {
    const onPress = jest.fn();
    wrap(<ExpenseRow {...base} onPress={onPress} expense={expense({})} />);
    fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

const budget = (id: string, category: string, currency: string, amount: number) =>
  ({ id, category, currency, amount_minor: amount, trip_id: 't' }) as never;

function summaryWith(
  progress: ExpenseSummary['budgets']['progress'],
  extra: Partial<ExpenseSummary['budgets']> = {},
  categories: ExpenseSummary['categories'] = [],
): ExpenseSummary {
  return {
    expenses: [],
    totals: [],
    daily: { days: [], before: [], after: [], undated: [] },
    categories,
    budgets: {
      effective: progress.map((p) => p.budget),
      duplicates: [],
      progress,
      otherCurrencySpend: [],
      ...extra,
    },
  };
}

describe('CategoryView', () => {
  const noop = jest.fn();
  const renderView = (summary: ExpenseSummary) =>
    wrap(
      <CategoryView
        summary={summary}
        onFilterCategory={noop}
        onAddBudget={noop}
        onEditBudgets={noop}
      />,
    );

  it('shows remaining budget and the outside-budget line without converting', () => {
    renderView(
      summaryWith(
        [
          {
            budget: budget('b1', 'food', 'EUR', 30000),
            spentMinor: 21000,
            remainingMinor: 9000,
            over: false,
          },
        ],
        {
          otherCurrencySpend: [{ category: 'food', totals: [{ currency: 'TRY', minor: 150000 }] }],
        },
        [
          { category: 'food', currency: 'EUR', minor: 21000, count: 3 },
          { category: 'food', currency: 'TRY', minor: 150000, count: 1 },
        ],
      ),
    );
    expect(screen.getByText('Kalan 90,00 €', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Bütçeye dahil değil · 1.500,00 ₺')).toBeTruthy();
  });

  it('marks an overspent budget with text, not only colour', () => {
    renderView(
      summaryWith([
        {
          budget: budget('b1', 'food', 'EUR', 30000),
          spentMinor: 33000,
          remainingMinor: -3000,
          over: true,
        },
      ]),
    );
    expect(screen.getByText('30,00 € aşıldı', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText('300,00 avro bütçe 30,00 avro aşıldı')).toBeTruthy();
  });

  it('says Bütçe doldu at exactly 100%', () => {
    renderView(
      summaryWith([
        {
          budget: budget('b1', 'food', 'EUR', 30000),
          spentMinor: 30000,
          remainingMinor: 0,
          over: false,
        },
      ]),
    );
    expect(screen.getByText('Bütçe doldu', { includeHiddenElements: true })).toBeTruthy();
  });

  it('warns about a duplicate budget and offers to edit the budgets', () => {
    const progress = [
      {
        budget: budget('b1', 'food', 'EUR', 30000),
        spentMinor: 0,
        remainingMinor: 30000,
        over: false,
      },
    ];
    renderView(
      summaryWith(progress, {
        duplicates: [{ category: 'food', currency: 'EUR', keptId: 'b1', extraIds: ['b2'] }],
      }),
    );
    expect(screen.getByText('Bu kategori için iki EUR bütçesi var. Birini sil.')).toBeTruthy();
  });

  it('offers Bütçe ekle for a category with spending but no budget', () => {
    renderView(
      summaryWith([], {}, [{ category: 'transport', currency: 'TRY', minor: 5000, count: 1 }]),
    );
    expect(screen.getByLabelText('Ulaşım için bütçe ekle')).toBeTruthy();
    expect(buildCategoryView(summaryWith([], {}, [])).rows).toHaveLength(0);
  });
});
