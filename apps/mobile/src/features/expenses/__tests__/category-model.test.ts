import type { ExpenseSummary } from '../use-expenses';
import { buildCategoryView } from '../category-model';

const budget = (id: string, category: string, currency: string, amount: number) =>
  ({ id, category, currency, amount_minor: amount }) as never;

function summary(
  over: Partial<ExpenseSummary['budgets']>,
  categories: ExpenseSummary['categories'],
) {
  return {
    expenses: [],
    totals: [],
    daily: { days: [], before: [], after: [], undated: [] },
    categories,
    budgets: { effective: [], duplicates: [], progress: [], otherCurrencySpend: [], ...over },
  } as ExpenseSummary;
}

describe('buildCategoryView', () => {
  it('lists only categories with spending or a budget and counts the rest', () => {
    const view = buildCategoryView(
      summary(
        {
          progress: [
            {
              budget: budget('b1', 'food', 'EUR', 30000),
              spentMinor: 21000,
              remainingMinor: 9000,
              over: false,
            },
          ],
        },
        [{ category: 'transport', currency: 'TRY', minor: 5000, count: 1 }],
      ),
    );
    expect(view.rows.map((r) => r.category)).toEqual(['transport', 'food']);
    expect(view.omitted).toBe(5);
  });

  it('flags a duplicate budget key', () => {
    const view = buildCategoryView(
      summary(
        {
          duplicates: [{ category: 'food', currency: 'EUR', keptId: 'b1', extraIds: ['b2'] }],
          progress: [
            {
              budget: budget('b1', 'food', 'EUR', 30000),
              spentMinor: 0,
              remainingMinor: 30000,
              over: false,
            },
          ],
        },
        [],
      ),
    );
    expect(view.rows[0]?.budgets[0]?.duplicate).toBe(true);
  });

  it('adds a total budget line only for a currency budgeted in two or more categories', () => {
    const view = buildCategoryView(
      summary(
        {
          progress: [
            {
              budget: budget('b1', 'food', 'EUR', 30000),
              spentMinor: 21000,
              remainingMinor: 9000,
              over: false,
            },
            {
              budget: budget('b2', 'transport', 'EUR', 60000),
              spentMinor: 33000,
              remainingMinor: 27000,
              over: false,
            },
            {
              budget: budget('b3', 'other', 'HUF', 100000),
              spentMinor: 0,
              remainingMinor: 100000,
              over: false,
            },
          ],
        },
        [],
      ),
    );
    expect(view.totalBudgets).toEqual([{ currency: 'EUR', spentMinor: 54000, budgetMinor: 90000 }]);
  });
});
