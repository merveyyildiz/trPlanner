import {
  currencyFractionDigits,
  EXPENSE_CATEGORIES,
  parseMoneyInput,
  type ExpenseCategory,
  type MoneyParseResult,
} from '@trplanner/shared';

import { formatMoney } from '@/features/itinerary/item-format';

import type { ExpenseTarget } from './types';

// Pure form model for the expense and budget forms (UX spec S4, S5.2, S8).

export const TITLE_MAX = 200;
export const NOTE_MAX = 2000;
const CURRENCY = /^[A-Z]{3}$/;
const DATE_INPUT = /^(\d{2})\.(\d{2})\.(\d{4})$/;

export const FORM_MESSAGES = {
  amountRequired: 'Tutar gir.',
  amountZero: "Tutar 0'dan büyük olmalı.",
  currency: 'Para birimi seç',
  category: 'Kategori seç.',
  date: 'Geçerli bir tarih gir (GG.AA.YYYY).',
  title: `Başlık en fazla ${TITLE_MAX} karakter olabilir.`,
  note: 'Not en fazla 2.000 karakter olabilir.',
} as const;

/** One message per parser outcome (UX spec S8). */
type MoneyParseReason = Extract<MoneyParseResult, { ok: false }>['reason'];

export function moneyReasonMessage(reason: MoneyParseReason, currency: string): string {
  switch (reason) {
    case 'empty':
      return FORM_MESSAGES.amountRequired;
    case 'chars':
      return 'Sadece rakam, nokta ve virgül yaz.';
    case 'edge':
      return 'Tutar bir rakamla başlayıp bitmeli.';
    case 'grouping':
      return 'Binlik ayraçları 3 hanede bir koy (örn. 1.250.000).';
    case 'decimals': {
      const digits = currencyFractionDigits(currency);
      return digits === 0
        ? `${currency} kuruşsuz girilir. Virgülden sonrasını sil.`
        : `${currency} için en fazla ${digits} ondalık hane yazılabilir.`;
    }
    case 'range':
      return 'Bu tutar çok büyük.';
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}

export interface AmountCheck {
  minor: number | null;
  error: string | null;
  /** `= 1.250,50 €` when the text is valid and contains a separator (shows how it was read). */
  readout: string | null;
}

/** Validates amount text for a currency; positive amounts only (an expense of 0 means nothing). */
export function checkAmount(text: string, currencyText: string): AmountCheck {
  const currency = currencyText.trim().toUpperCase();
  if (text.trim() === '') {
    return { minor: null, error: FORM_MESSAGES.amountRequired, readout: null };
  }
  if (!CURRENCY.test(currency)) {
    return { minor: null, error: FORM_MESSAGES.currency, readout: null };
  }
  const result = parseMoneyInput(text, currency);
  if (!result.ok) {
    return { minor: null, error: moneyReasonMessage(result.reason, currency), readout: null };
  }
  if (result.minor <= 0) {
    return { minor: null, error: FORM_MESSAGES.amountZero, readout: null };
  }
  const hasSeparator = /[.,]/.test(text);
  return {
    minor: result.minor,
    error: null,
    readout: hasSeparator ? `= ${formatMoney(result.minor, currency)}` : null,
  };
}

/** `GG.AA.YYYY` -> `YYYY-MM-DD`, or null when it is not a real calendar date. */
export function parseDateInput(text: string): string | null {
  const match = DATE_INPUT.exec(text.trim());
  if (match === null) return null;
  const [, dd, mm, yyyy] = match;
  const year = Number(yyyy);
  const month = Number(mm);
  const day = Number(dd);
  if (year < 1900 || year > 2200) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  const valid =
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day;
  return valid ? `${yyyy}-${mm}-${dd}` : null;
}

export interface ExpenseFormValues {
  amount: string;
  currency: string;
  category: ExpenseCategory | null;
  spentOn: string | null;
  link: ExpenseTarget | null;
  title: string;
  note: string;
}

export interface ExpenseFormErrors {
  amount?: string;
  currency?: string;
  category?: string;
  title?: string;
  note?: string;
}

export interface ValidExpense {
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  spentOn: string | null;
  link: ExpenseTarget | null;
  title: string;
  note: string;
}

/** The field a failed save should focus first (UX spec S4: top to bottom). */
export const FIELD_ORDER = ['amount', 'currency', 'category', 'title', 'note'] as const;

export function validateExpense(
  values: ExpenseFormValues,
): { ok: true; value: ValidExpense } | { ok: false; errors: ExpenseFormErrors } {
  const errors: ExpenseFormErrors = {};
  const check = checkAmount(values.amount, values.currency);
  if (check.error !== null) {
    if (check.error === FORM_MESSAGES.currency) errors.currency = check.error;
    else errors.amount = check.error;
  }
  if (values.category === null) errors.category = FORM_MESSAGES.category;
  else if (!(EXPENSE_CATEGORIES as readonly string[]).includes(values.category)) {
    errors.category = FORM_MESSAGES.category;
  }
  if (values.title.trim().length > TITLE_MAX) errors.title = FORM_MESSAGES.title;
  if (values.note.trim().length > NOTE_MAX) errors.note = FORM_MESSAGES.note;
  if (Object.keys(errors).length > 0 || check.minor === null || values.category === null) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      category: values.category,
      amountMinor: check.minor,
      currency: values.currency.trim().toUpperCase(),
      spentOn: values.spentOn,
      link: values.link,
      title: values.title,
      note: values.note,
    },
  };
}

/** Currency chips: those already used on the trip (most used first), then the usual four; max 6. */
export function currencyChoices(used: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const code of used) counts.set(code, (counts.get(code) ?? 0) + 1);
  const ordered = [...counts.entries()]
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1))
    .map(([code]) => code);
  for (const code of ['TRY', 'EUR', 'USD', 'GBP']) {
    if (!ordered.includes(code)) ordered.push(code);
  }
  return ordered.slice(0, 6);
}

/**
 * Amount fields take digits, `.`, `,` and spaces only (NBSP and narrow NBSP included, which
 * pasted amounts often carry). Anything else is dropped as it is typed or pasted, so the parser's
 * "chars" error is a backstop, not something a user normally sees.
 */
export function sanitizeAmountInput(text: string): string {
  return text.replace(/[^\d.,\s\u00A0\u202F]/g, '');
}
