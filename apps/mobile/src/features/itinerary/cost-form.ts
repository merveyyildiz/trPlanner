import { parseMoneyInput } from '@trplanner/shared';

import { moneyReasonMessage } from '@/features/expenses/expense-form';

// Cost entry for the transport and stay forms: amount text + ISO currency -> minor units. Same
// rules and copy as the item form (FORM_MESSAGES), kept pure so forms and tests share them.

export const COST_MESSAGES = {
  currency: 'Para birimi seç',
} as const;

const CURRENCY = /^[A-Z]{3}$/;

export interface ParsedCost {
  costMinor: number | null;
  costCurrency: string | null;
  errors: { cost?: string; currency?: string };
}

export function parseCost(amountText: string, currencyText: string): ParsedCost {
  if (amountText.trim() === '') {
    return { costMinor: null, costCurrency: null, errors: {} };
  }
  const currency = currencyText.trim().toUpperCase();
  if (!CURRENCY.test(currency)) {
    return { costMinor: null, costCurrency: null, errors: { currency: COST_MESSAGES.currency } };
  }
  const parsed = parseMoneyInput(amountText, currency);
  if (!parsed.ok) {
    return {
      costMinor: null,
      costCurrency: null,
      errors: { cost: moneyReasonMessage(parsed.reason, currency) },
    };
  }
  return { costMinor: parsed.minor, costCurrency: currency, errors: {} };
}
