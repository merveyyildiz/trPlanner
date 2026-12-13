import { describe, expect, it } from 'vitest';
import {
  EXPENSE_NOTE_MAX,
  EXPENSE_TITLE_MAX,
  ExpenseBudgetCreatePatch,
  ExpenseBudgetUpdatePatch,
  ExpenseCreatePatch,
  ExpenseUpdatePatch,
  MONEY_AMOUNT_MAX,
  expenseLinkIssue,
} from './expenses.js';
import { SYNC_ENTITIES_PUSH_ORDER, SYNC_ENTITY_REGISTRY } from './sync.js';

const TRIP = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const ITEM = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const STAY = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d';

const base = { trip_id: TRIP, category: 'food', amount_minor: 1250, currency: 'EUR' };

describe('ExpenseCreatePatch (mirrors the expenses DB CHECKs)', () => {
  it('defaults every optional field to null', () => {
    expect(ExpenseCreatePatch.parse(base)).toEqual({
      ...base,
      item_id: null,
      stay_id: null,
      spent_on: null,
      title: null,
      note: null,
    });
  });

  it('accepts the boundaries', () => {
    const ok = ExpenseCreatePatch.safeParse({
      ...base,
      amount_minor: MONEY_AMOUNT_MAX,
      item_id: ITEM,
      spent_on: '2026-02-28',
      title: 'x'.repeat(EXPENSE_TITLE_MAX),
      note: 'y'.repeat(EXPENSE_NOTE_MAX),
    });
    expect(ok.success).toBe(true);
    expect(ExpenseCreatePatch.safeParse({ ...base, amount_minor: 1 }).success).toBe(true);
  });

  it.each([
    ['amount 0 (expenses_amount_check)', { amount_minor: 0 }],
    ['negative amount', { amount_minor: -5 }],
    ['over the cap', { amount_minor: MONEY_AMOUNT_MAX + 1 }],
    ['fractional amount', { amount_minor: 1.5 }],
    ['string amount', { amount_minor: '12' }],
    ['lowercase currency (expenses_currency_check)', { currency: 'eur' }],
    ['4-letter currency', { currency: 'EURO' }],
    ['missing currency', { currency: undefined }],
    ['unknown category (expenses_category_check)', { category: 'drinks' }],
    ['two links (expenses_single_link_check)', { item_id: ITEM, stay_id: STAY }],
    ['empty title', { title: '' }],
    ['title too long', { title: 'x'.repeat(EXPENSE_TITLE_MAX + 1) }],
    ['empty note', { note: '' }],
    ['note too long', { note: 'y'.repeat(EXPENSE_NOTE_MAX + 1) }],
    ['bad date', { spent_on: '2026-02-30' }],
    ['date with time', { spent_on: '2026-02-01T10:00' }],
    ['non-uuid link', { item_id: 'nope' }],
    ['unknown field', { extra: 1 }],
  ])('rejects %s', (_name, bad) => {
    expect(ExpenseCreatePatch.safeParse({ ...base, ...bad }).success).toBe(false);
  });

  it('rejects a missing trip_id', () => {
    expect(ExpenseCreatePatch.safeParse({ ...base, trip_id: undefined }).success).toBe(false);
  });
});

describe('ExpenseUpdatePatch', () => {
  it('accepts the empty patch and single fields', () => {
    expect(ExpenseUpdatePatch.safeParse({}).success).toBe(true);
    expect(ExpenseUpdatePatch.safeParse({ category: 'fees' }).success).toBe(true);
    expect(ExpenseUpdatePatch.safeParse({ title: null, note: null, spent_on: null }).success).toBe(
      true,
    );
  });

  it('requires the amount and currency pair together', () => {
    expect(ExpenseUpdatePatch.safeParse({ amount_minor: 5, currency: 'JPY' }).success).toBe(true);
    expect(ExpenseUpdatePatch.safeParse({ amount_minor: 5 }).success).toBe(false);
    expect(ExpenseUpdatePatch.safeParse({ currency: 'JPY' }).success).toBe(false);
  });

  it('requires item_id and stay_id together, at most one set', () => {
    expect(ExpenseUpdatePatch.safeParse({ item_id: ITEM, stay_id: null }).success).toBe(true);
    expect(ExpenseUpdatePatch.safeParse({ item_id: null, stay_id: null }).success).toBe(true);
    expect(ExpenseUpdatePatch.safeParse({ item_id: ITEM }).success).toBe(false);
    expect(ExpenseUpdatePatch.safeParse({ stay_id: STAY }).success).toBe(false);
    expect(ExpenseUpdatePatch.safeParse({ item_id: ITEM, stay_id: STAY }).success).toBe(false);
  });

  it.each([
    { amount_minor: 0, currency: 'EUR' },
    { amount_minor: MONEY_AMOUNT_MAX + 1, currency: 'EUR' },
    { amount_minor: 5, currency: 'eur' },
    { category: 'drinks' },
    { title: '' },
    { note: 'y'.repeat(EXPENSE_NOTE_MAX + 1) },
    { spent_on: 'tomorrow' },
    { trip_id: TRIP },
  ])('rejects %j', (bad) => {
    expect(ExpenseUpdatePatch.safeParse(bad).success).toBe(false);
  });
});

describe('expenseLinkIssue', () => {
  it('allows none or one link', () => {
    expect(expenseLinkIssue({ item_id: null, stay_id: null })).toBeNull();
    expect(expenseLinkIssue({ item_id: ITEM, stay_id: null })).toBeNull();
    expect(expenseLinkIssue({ item_id: null, stay_id: STAY })).toBeNull();
    expect(expenseLinkIssue({ item_id: ITEM, stay_id: STAY })).not.toBeNull();
  });
});

describe('ExpenseBudget patches (mirror the expense_budgets DB CHECKs)', () => {
  const budget = { trip_id: TRIP, category: 'food', currency: 'EUR', amount_minor: 30000 };

  it('accepts a valid create and the amount boundaries', () => {
    expect(ExpenseBudgetCreatePatch.safeParse(budget).success).toBe(true);
    expect(
      ExpenseBudgetCreatePatch.safeParse({ ...budget, amount_minor: MONEY_AMOUNT_MAX }).success,
    ).toBe(true);
  });

  it.each([
    { amount_minor: 0 },
    { amount_minor: MONEY_AMOUNT_MAX + 1 },
    { amount_minor: 2.5 },
    { currency: 'eur' },
    { currency: undefined },
    { category: 'drinks' },
    { extra: 1 },
  ])('rejects create %j', (bad) => {
    expect(ExpenseBudgetCreatePatch.safeParse({ ...budget, ...bad }).success).toBe(false);
  });

  it('update changes only the amount; category and currency are immutable', () => {
    expect(ExpenseBudgetUpdatePatch.safeParse({ amount_minor: 5 }).success).toBe(true);
    expect(ExpenseBudgetUpdatePatch.safeParse({ amount_minor: 0 }).success).toBe(false);
    expect(ExpenseBudgetUpdatePatch.safeParse({ category: 'fees' }).success).toBe(false);
    expect(ExpenseBudgetUpdatePatch.safeParse({ currency: 'JPY' }).success).toBe(false);
    expect(ExpenseBudgetUpdatePatch.safeParse({ trip_id: TRIP }).success).toBe(false);
  });
});

describe('sync registry', () => {
  it('registers expenses and expense_budgets after reminders, parents first', () => {
    expect(SYNC_ENTITY_REGISTRY.expenses.parents).toEqual(['trips', 'itinerary_items', 'stays']);
    expect(SYNC_ENTITY_REGISTRY.expense_budgets.parents).toEqual(['trips']);
    const order = [...SYNC_ENTITIES_PUSH_ORDER];
    expect(order.indexOf('expenses')).toBeGreaterThan(order.indexOf('reminders'));
    expect(order.indexOf('expense_budgets')).toBeGreaterThan(order.indexOf('expenses'));
    expect(order.indexOf('expenses')).toBeGreaterThan(order.indexOf('itinerary_items'));
    expect(order.indexOf('expenses')).toBeGreaterThan(order.indexOf('stays'));
  });
});
