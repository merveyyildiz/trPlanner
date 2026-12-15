import type { CurrencyTotal } from '@trplanner/shared';

import type { LinkOption } from './link-options';

// Item and stay `cost_minor` is a planned cost (ADR 0023): it is shown next to the expenses but
// never added to their totals, so nothing is counted twice and nothing a user typed is hidden.

export interface PlannedCost {
  key: string;
  option: LinkOption;
  costMinor: number;
  costCurrency: string;
  /** An expense is already linked to this record, so the planned cost has been spent. */
  hasExpense: boolean;
}

export interface PlannedCosts {
  rows: PlannedCost[];
  /** Sum per currency of the rows that have no expense yet; currencies are never merged. */
  totals: CurrencyTotal[];
}

export function buildPlannedCosts(
  options: readonly LinkOption[],
  linkedKeys: ReadonlySet<string>,
): PlannedCosts {
  const rows: PlannedCost[] = [];
  for (const option of options) {
    if (option.costMinor === null || option.costCurrency === null || option.costMinor <= 0) {
      continue;
    }
    rows.push({
      key: option.key,
      option,
      costMinor: option.costMinor,
      costCurrency: option.costCurrency,
      hasExpense: linkedKeys.has(option.key),
    });
  }
  rows.sort((a, b) => {
    if (a.option.sectionOrder !== b.option.sectionOrder) {
      return a.option.sectionOrder - b.option.sectionOrder;
    }
    return a.option.title.localeCompare(b.option.title, 'tr');
  });

  const byCurrency = new Map<string, number>();
  for (const row of rows) {
    if (row.hasExpense) continue;
    byCurrency.set(row.costCurrency, (byCurrency.get(row.costCurrency) ?? 0) + row.costMinor);
  }
  const totals = [...byCurrency.entries()]
    .map(([currency, minor]) => ({ currency, minor }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
  return { rows, totals };
}
