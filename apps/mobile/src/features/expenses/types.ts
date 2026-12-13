import {
  EXPENSE_CATEGORIES,
  ExpenseBudgetWire,
  ExpenseWire,
  type ExpenseCategory,
} from '@trplanner/shared';

// Row schemas validate pull pages and conflict payloads; SQLite stores plain integers and text, so
// the stored shape is the wire shape.
export const ExpenseRowSchema = ExpenseWire;
export const ExpenseBudgetRowSchema = ExpenseBudgetWire;
export type Expense = ExpenseWire;
export type ExpenseBudget = ExpenseBudgetWire;

/** What an expense can be linked to: an itinerary item (flight, meal, activity...) or a stay. */
export type ExpenseTarget = { kind: 'item'; itemId: string } | { kind: 'stay'; stayId: string };

export function expenseTargetOf(
  expense: Pick<Expense, 'item_id' | 'stay_id'>,
): ExpenseTarget | null {
  if (expense.item_id !== null) return { kind: 'item', itemId: expense.item_id };
  if (expense.stay_id !== null) return { kind: 'stay', stayId: expense.stay_id };
  return null;
}

export function expenseTargetKey(target: ExpenseTarget | null): string {
  if (target === null) return 'none';
  switch (target.kind) {
    case 'item':
      return `item:${target.itemId}`;
    case 'stay':
      return `stay:${target.stayId}`;
    default: {
      const unreachable: never = target;
      return unreachable;
    }
  }
}

export function targetColumns(target: ExpenseTarget | null): {
  item_id: string | null;
  stay_id: string | null;
} {
  if (target === null) return { item_id: null, stay_id: null };
  return target.kind === 'item'
    ? { item_id: target.itemId, stay_id: null }
    : { item_id: null, stay_id: target.stayId };
}

// Turkish labels per docs/design/screens/expenses.md (category table).
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  accommodation: 'Konaklama',
  transport: 'Ulaşım',
  food: 'Yeme & içme',
  activities: 'Aktiviteler',
  shopping: 'Alışveriş',
  fees: 'Harçlar & ücretler',
  other: 'Diğer',
};

export function expenseCategoryLabel(category: string): string {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(category)
    ? EXPENSE_CATEGORY_LABELS[category as ExpenseCategory]
    : category;
}

/** Count and per-currency sums of the expenses on one record; currencies are never merged. */
export interface LinkedExpenseSummary {
  count: number;
  totals: { currency: string; minor: number }[];
}
