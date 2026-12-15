import { fireEvent, render, screen } from '@testing-library/react-native';

import { ThemeProvider } from '@/ui/theme';

import { PlannedCosts } from '../components/PlannedCosts';
import type { LinkOption } from '../link-options';
import { buildPlannedCosts } from '../planned-costs';

// @/ui re-exports PageHeader, which pulls in expo-router's ESM navigation stack; not needed here.
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));

function option(over: Partial<LinkOption> & Pick<LinkOption, 'key' | 'title'>): LinkOption {
  return {
    target: { kind: 'stay', stayId: over.key },
    section: 'Konaklama',
    sectionOrder: 1,
    date: null,
    category: 'accommodation',
    costMinor: null,
    costCurrency: null,
    searchText: '',
    ...over,
  };
}

const hotel = option({
  key: 'stay:h',
  title: 'Hotel Vienna',
  costMinor: 45000,
  costCurrency: 'EUR',
});
const museum = option({
  key: 'item:m',
  title: 'Müze',
  section: 'Gün 2',
  sectionOrder: 12,
  category: 'activities',
  costMinor: 1500,
  costCurrency: 'EUR',
});
const noPrice = option({ key: 'item:n', title: 'Yürüyüş' });
const zero = option({ key: 'item:z', title: 'Ücretsiz', costMinor: 0, costCurrency: 'EUR' });

describe('buildPlannedCosts', () => {
  it('keeps only records with a price, in section order', () => {
    const { rows } = buildPlannedCosts([museum, noPrice, hotel, zero], new Set());
    expect(rows.map((r) => r.option.title)).toEqual(['Hotel Vienna', 'Müze']);
  });

  it('sums per currency and never merges currencies', () => {
    const lira = option({ key: 'item:l', title: 'Çay', costMinor: 5000, costCurrency: 'TRY' });
    const { totals } = buildPlannedCosts([hotel, museum, lira], new Set());
    expect(totals).toEqual([
      { currency: 'EUR', minor: 46500 },
      { currency: 'TRY', minor: 5000 },
    ]);
  });

  it('marks a record with a linked expense and leaves it out of the open total', () => {
    const { rows, totals } = buildPlannedCosts([hotel, museum], new Set(['stay:h']));
    expect(rows.find((r) => r.key === 'stay:h')?.hasExpense).toBe(true);
    expect(totals).toEqual([{ currency: 'EUR', minor: 1500 }]);
  });

  it('is empty when nothing has a price', () => {
    expect(buildPlannedCosts([noPrice], new Set())).toEqual({ rows: [], totals: [] });
  });
});

describe('PlannedCosts', () => {
  const wrap = (node: React.ReactElement) =>
    render(<ThemeProvider scheme="light">{node}</ThemeProvider>);

  it('renders nothing without planned prices', () => {
    wrap(<PlannedCosts planned={{ rows: [], totals: [] }} onAddExpense={jest.fn()} />);
    expect(screen.queryByTestId('planned-costs')).toBeNull();
  });

  it('shows a hotel price and adds it as an expense linked to that stay', () => {
    const onAddExpense = jest.fn();
    wrap(
      <PlannedCosts planned={buildPlannedCosts([hotel], new Set())} onAddExpense={onAddExpense} />,
    );
    expect(screen.getByText('Planlanan ücretler')).toBeTruthy();
    expect(screen.getByText('Hotel Vienna')).toBeTruthy();
    expect(screen.getAllByText(/450,00/).length).toBeGreaterThan(0);
    fireEvent.press(screen.getByLabelText('Hotel Vienna için harcama olarak ekle'));
    expect(onAddExpense).toHaveBeenCalledWith(hotel);
  });

  it('shows "Harcama eklendi" instead of the button once an expense exists', () => {
    wrap(
      <PlannedCosts
        planned={buildPlannedCosts([hotel], new Set(['stay:h']))}
        onAddExpense={jest.fn()}
      />,
    );
    expect(screen.getByText('Harcama eklendi')).toBeTruthy();
    expect(screen.queryByLabelText('Hotel Vienna için harcama olarak ekle')).toBeNull();
  });
});
