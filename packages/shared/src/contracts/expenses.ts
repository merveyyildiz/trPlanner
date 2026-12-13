import { z } from 'zod';
import { IsoDateField } from './trips.js';

// ADR 0023. An expense is an actual spend: amount (integer minor units) + currency, a category,
// an optional calendar date, optional title / note and an optional link to ONE item or stay
// (exclusive arc). Budgets are separate rows per (trip, category, currency); category and
// currency of a budget are immutable. Amounts of different currencies are never combined.

export const EXPENSE_CATEGORIES = [
  'accommodation',
  'transport',
  'food',
  'activities',
  'shopping',
  'fees',
  'other',
] as const;
export const ExpenseCategory = z.enum(EXPENSE_CATEGORIES);
export type ExpenseCategory = z.infer<typeof ExpenseCategory>;

/** Upper bound per row (DB CHECK `<= 10^13`): thousands of rows still sum below MAX_SAFE_INTEGER. */
export const MONEY_AMOUNT_MAX = 10 ** 13;
export const EXPENSE_TITLE_MAX = 200;
export const EXPENSE_NOTE_MAX = 2000;

const AmountField = z.number().int().min(1).max(MONEY_AMOUNT_MAX);
const CurrencyField = z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code');
const TitleField = z.string().min(1).max(EXPENSE_TITLE_MAX);
const NoteField = z.string().min(1).max(EXPENSE_NOTE_MAX);

export interface ExpenseLink {
  item_id: string | null;
  stay_id: string | null;
}

/** "At most one link" (the DB CHECK `expenses_single_link_check`: `num_nonnulls(item_id, stay_id) <= 1`). */
export function expenseLinkIssue(l: ExpenseLink): string | null {
  const set = [l.item_id, l.stay_id].filter((v) => v !== null).length;
  return set <= 1 ? null : 'an expense can link to at most one of item_id, stay_id';
}

export const ExpenseCreatePatch = z
  .strictObject({
    trip_id: z.uuid(),
    item_id: z.uuid().nullable().default(null),
    stay_id: z.uuid().nullable().default(null),
    category: ExpenseCategory,
    amount_minor: AmountField,
    currency: CurrencyField,
    spent_on: IsoDateField.nullable().default(null),
    title: TitleField.nullable().default(null),
    note: NoteField.nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const issue = expenseLinkIssue(v);
    if (issue) ctx.addIssue({ code: 'custom', message: issue, path: ['item_id'] });
  });
export type ExpenseCreatePatch = z.infer<typeof ExpenseCreatePatch>;

// Paired fields travel together (paired-fields.ts on the device): amount_minor + currency, and
// item_id + stay_id. trip_id is immutable.
export const ExpenseUpdatePatch = z
  .strictObject({
    category: ExpenseCategory.optional(),
    amount_minor: AmountField.optional(),
    currency: CurrencyField.optional(),
    item_id: z.uuid().nullable().optional(),
    stay_id: z.uuid().nullable().optional(),
    spent_on: IsoDateField.nullable().optional(),
    title: TitleField.nullable().optional(),
    note: NoteField.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.amount_minor === undefined) !== (v.currency === undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'amount_minor and currency must be sent together',
        path: ['amount_minor'],
      });
    }
    if ((v.item_id === undefined) !== (v.stay_id === undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'item_id and stay_id must be sent together',
        path: ['item_id'],
      });
      return;
    }
    if (v.item_id !== undefined && v.stay_id !== undefined) {
      const issue = expenseLinkIssue({ item_id: v.item_id, stay_id: v.stay_id });
      if (issue) ctx.addIssue({ code: 'custom', message: issue, path: ['item_id'] });
    }
  });
export type ExpenseUpdatePatch = z.infer<typeof ExpenseUpdatePatch>;

export const ExpenseWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  item_id: z.string().nullable(),
  stay_id: z.string().nullable(),
  category: ExpenseCategory,
  amount_minor: z.number().int(),
  currency: z.string(),
  spent_on: z.string().nullable(),
  title: z.string().nullable(),
  note: z.string().nullable(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type ExpenseWire = z.infer<typeof ExpenseWire>;

export const ExpenseBudgetCreatePatch = z.strictObject({
  trip_id: z.uuid(),
  category: ExpenseCategory,
  currency: CurrencyField,
  amount_minor: AmountField,
});
export type ExpenseBudgetCreatePatch = z.infer<typeof ExpenseBudgetCreatePatch>;

// Category and currency are immutable (change = delete + create).
export const ExpenseBudgetUpdatePatch = z.strictObject({
  amount_minor: AmountField.optional(),
});
export type ExpenseBudgetUpdatePatch = z.infer<typeof ExpenseBudgetUpdatePatch>;

export const ExpenseBudgetWire = z.object({
  id: z.string(),
  trip_id: z.string(),
  category: ExpenseCategory,
  currency: z.string(),
  amount_minor: z.number().int(),
  version: z.number().int(),
  server_seq: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});
export type ExpenseBudgetWire = z.infer<typeof ExpenseBudgetWire>;
