import type { Expense } from '../types';
import { categoryShares, formatPercent } from '../category-shares';

function expense(category: Expense['category'], minor: number, currency = 'EUR'): Expense {
  return { category, amount_minor: minor, currency } as Expense;
}

describe('categoryShares', () => {
  it('groups one currency by category, largest first', () => {
    const shares = categoryShares(
      [
        expense('food', 3000),
        expense('food', 1000),
        expense('transport', 6000),
        expense('food', 999, 'TRY'),
      ],
      'EUR',
    );
    expect(shares.map((s) => [s.category, s.minor, s.percent])).toEqual([
      ['transport', 6000, 60],
      ['food', 4000, 40],
    ]);
  });

  it('is empty without spending in that currency', () => {
    expect(categoryShares([expense('food', 100, 'TRY')], 'EUR')).toEqual([]);
  });

  it('rounds to one decimal', () => {
    const [first] = categoryShares([expense('food', 1), expense('other', 2)], 'EUR');
    expect(first?.percent).toBe(66.7);
  });
});

describe('formatPercent', () => {
  it('uses a decimal comma', () => {
    expect(formatPercent(61.8)).toBe('%61,8');
    expect(formatPercent(40)).toBe('%40');
  });
});
