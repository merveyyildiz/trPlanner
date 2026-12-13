import { describe, expect, it } from 'vitest';
import type { ExpenseCategory } from '../contracts/expenses.js';
import { budgetProgress, effectiveBudgets, type BudgetLike } from './budgets.js';
import { categoryBreakdown, dailyTotals, totalsByCurrency, type ExpenseLike } from './totals.js';

function exp(
  category: ExpenseCategory,
  amount_minor: number,
  currency: string,
  spent_on: string | null = null,
): ExpenseLike {
  return { category, amount_minor, currency, spent_on };
}

function bud(id: string, category: ExpenseCategory, currency: string, amount_minor: number) {
  return { id, category, currency, amount_minor } satisfies BudgetLike;
}

describe('totalsByCurrency', () => {
  it('never merges currencies and orders by code', () => {
    const result = totalsByCurrency([
      exp('food', 1000, 'EUR'),
      exp('food', 12500, 'JPY'),
      exp('fees', 250, 'EUR'),
      exp('other', 9000, 'TRY'),
    ]);
    expect(result).toEqual([
      { currency: 'EUR', minor: 1250 },
      { currency: 'JPY', minor: 12500 },
      { currency: 'TRY', minor: 9000 },
    ]);
  });

  it('is empty for no expenses', () => {
    expect(totalsByCurrency([])).toEqual([]);
  });

  it('guards against unsafe sums', () => {
    expect(() =>
      totalsByCurrency([exp('food', Number.MAX_SAFE_INTEGER, 'EUR'), exp('food', 1, 'EUR')]),
    ).toThrow(RangeError);
  });
});

describe('dailyTotals', () => {
  const days = ['2026-05-02', '2026-05-01', '2026-05-03'];

  it('groups in-range, before, after and undated, per currency', () => {
    const result = dailyTotals(
      [
        exp('food', 500, 'EUR', '2026-05-01'),
        exp('food', 700, 'EUR', '2026-05-01'),
        exp('food', 12500, 'JPY', '2026-05-01'),
        exp('fees', 100, 'EUR', '2026-05-03'),
        exp('fees', 50, 'EUR', '2026-04-30'),
        exp('fees', 60, 'EUR', '2026-05-04'),
        exp('other', 5, 'TRY'),
      ],
      days,
    );
    expect(result.days).toEqual([
      {
        date: '2026-05-01',
        totals: [
          { currency: 'EUR', minor: 1200 },
          { currency: 'JPY', minor: 12500 },
        ],
      },
      { date: '2026-05-02', totals: [] },
      { date: '2026-05-03', totals: [{ currency: 'EUR', minor: 100 }] },
    ]);
    expect(result.before).toEqual([{ currency: 'EUR', minor: 50 }]);
    expect(result.after).toEqual([{ currency: 'EUR', minor: 60 }]);
    expect(result.undated).toEqual([{ currency: 'TRY', minor: 5 }]);
  });

  it('keeps spending dated inside the range but on a missing day', () => {
    const result = dailyTotals(
      [exp('food', 10, 'EUR', '2026-05-02')],
      ['2026-05-01', '2026-05-03'],
    );
    expect(result.days.map((d) => d.date)).toEqual(['2026-05-01', '2026-05-02', '2026-05-03']);
    expect(result.days[1]?.totals).toEqual([{ currency: 'EUR', minor: 10 }]);
  });

  it('without trip days, dated spending is "after" and nothing is lost', () => {
    const result = dailyTotals([exp('food', 10, 'EUR', '2026-05-02'), exp('food', 5, 'EUR')], []);
    expect(result.days).toEqual([]);
    expect(result.after).toEqual([{ currency: 'EUR', minor: 10 }]);
    expect(result.undated).toEqual([{ currency: 'EUR', minor: 5 }]);
  });

  it('is plain string math: a date-line day list changes nothing', () => {
    const result = dailyTotals(
      [exp('food', 10, 'NZD', '2026-05-02')],
      ['2026-05-01', '2026-05-02', '2026-05-03'],
    );
    expect(result.days[1]?.totals).toEqual([{ currency: 'NZD', minor: 10 }]);
  });
});

describe('categoryBreakdown', () => {
  it('orders by category enum then currency and counts rows', () => {
    const result = categoryBreakdown([
      exp('food', 100, 'TRY'),
      exp('food', 200, 'EUR'),
      exp('food', 50, 'EUR'),
      exp('accommodation', 9000, 'EUR'),
    ]);
    expect(result).toEqual([
      { category: 'accommodation', currency: 'EUR', minor: 9000, count: 1 },
      { category: 'food', currency: 'EUR', minor: 250, count: 2 },
      { category: 'food', currency: 'TRY', minor: 100, count: 1 },
    ]);
  });
});

describe('effectiveBudgets', () => {
  it('keeps the smallest id per (category, currency) and reports the rest', () => {
    const result = effectiveBudgets([
      bud('0198-c', 'food', 'EUR', 300),
      bud('0198-a', 'food', 'EUR', 100),
      bud('0198-b', 'food', 'EUR', 200),
      bud('0198-d', 'food', 'TRY', 2000),
      bud('0198-e', 'accommodation', 'EUR', 5000),
    ]);
    expect(result.effective.map((b) => b.id)).toEqual(['0198-e', '0198-a', '0198-d']);
    expect(result.duplicates).toEqual([
      { category: 'food', currency: 'EUR', keptId: '0198-a', extraIds: ['0198-b', '0198-c'] },
    ]);
  });

  it('has no duplicates for distinct keys', () => {
    expect(
      effectiveBudgets([bud('a', 'food', 'EUR', 1), bud('b', 'food', 'TRY', 1)]).duplicates,
    ).toEqual([]);
    expect(effectiveBudgets([])).toEqual({ effective: [], duplicates: [] });
  });
});

describe('budgetProgress', () => {
  const food = bud('b1', 'food', 'EUR', 30000);

  it('under budget', () => {
    const { progress } = budgetProgress([food], [exp('food', 10000, 'EUR')]);
    expect(progress).toEqual([
      { budget: food, spentMinor: 10000, remainingMinor: 20000, over: false },
    ]);
  });

  it('exactly the budget is not over', () => {
    const { progress } = budgetProgress([food], [exp('food', 30000, 'EUR')]);
    expect(progress[0]).toMatchObject({ spentMinor: 30000, remainingMinor: 0, over: false });
  });

  it('over budget has a negative remainder', () => {
    const { progress } = budgetProgress(
      [food],
      [exp('food', 25000, 'EUR'), exp('food', 6000, 'EUR')],
    );
    expect(progress[0]).toMatchObject({ spentMinor: 31000, remainingMinor: -1000, over: true });
  });

  it('keeps other-currency spending apart and never counts it', () => {
    const summary = budgetProgress(
      [food],
      [
        exp('food', 10000, 'EUR'),
        exp('food', 12500, 'JPY'),
        exp('food', 900, 'JPY'),
        exp('food', 5000, 'TRY'),
        exp('fees', 700, 'USD'),
      ],
    );
    expect(summary.progress[0]).toMatchObject({ spentMinor: 10000, over: false });
    expect(summary.otherCurrencySpend).toEqual([
      {
        category: 'food',
        totals: [
          { currency: 'JPY', minor: 13400 },
          { currency: 'TRY', minor: 5000 },
        ],
      },
    ]);
  });

  it('two currencies budgeted in one category are each compared on their own', () => {
    const tryBudget = bud('b2', 'food', 'TRY', 1000);
    const summary = budgetProgress(
      [food, tryBudget],
      [exp('food', 100, 'EUR'), exp('food', 1500, 'TRY')],
    );
    expect(summary.progress.map((p) => [p.budget.currency, p.over])).toEqual([
      ['EUR', false],
      ['TRY', true],
    ]);
    expect(summary.otherCurrencySpend).toEqual([]);
  });

  it('a category with no budget yields nothing here; a budget with no spending is zero spent', () => {
    const summary = budgetProgress([food], [exp('fees', 100, 'EUR')]);
    expect(summary.progress[0]).toMatchObject({
      spentMinor: 0,
      remainingMinor: 30000,
      over: false,
    });
    expect(summary.otherCurrencySpend).toEqual([]);
    expect(budgetProgress([], [exp('fees', 100, 'EUR')])).toEqual({
      progress: [],
      otherCurrencySpend: [],
    });
  });
});
