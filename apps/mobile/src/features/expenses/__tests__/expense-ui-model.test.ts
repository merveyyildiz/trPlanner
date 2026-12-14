import type { Expense } from '../types';
import {
  categoryForItemKind,
  dayGroupTitle,
  formatAmountList,
  groupExpenses,
  itemDeleteMessage,
  stayDeleteMessage,
  moneyHint,
  moneyPlaceholder,
  orderedTotals,
  spokenCategory,
  spokenMoney,
} from '../expense-model';
import {
  checkAmount,
  currencyChoices,
  parseDateInput,
  sanitizeAmountInput,
  validateExpense,
  type ExpenseFormValues,
} from '../expense-form';

function expense(id: string, over: Partial<Expense>): Expense {
  return {
    id,
    trip_id: 't',
    item_id: null,
    stay_id: null,
    category: 'food',
    amount_minor: 1000,
    currency: 'EUR',
    spent_on: null,
    title: null,
    note: null,
    version: 1,
    server_seq: 1,
    created_at: '2026-05-12T10:00:00.000Z',
    updated_at: '2026-05-12T10:00:00.000Z',
    deleted_at: null,
    ...over,
  } as Expense;
}

const DAYS = [
  { date: '2026-05-12', index: 1 },
  { date: '2026-05-13', index: 2 },
  { date: '2026-05-14', index: 3 },
];

describe('groupExpenses', () => {
  it('orders after, trip days newest first, before, undated and drops empty groups', () => {
    const groups = groupExpenses(
      [
        expense('a', { spent_on: '2026-05-13' }),
        expense('b', { spent_on: '2026-05-20' }),
        expense('c', { spent_on: '2026-05-14' }),
        expense('d', { spent_on: '2026-03-01' }),
        expense('e', { spent_on: null }),
      ],
      DAYS,
    );
    expect(groups.map((g) => g.key)).toEqual([
      'after',
      '2026-05-14',
      '2026-05-13',
      'before',
      'undated',
    ]);
    expect(groups[1]?.title).toBe('Gün 3 · 14 May Per');
  });

  it('keeps one total per currency inside a group', () => {
    const [group] = groupExpenses(
      [
        expense('a', { spent_on: '2026-05-13', amount_minor: 500 }),
        expense('b', { spent_on: '2026-05-13', amount_minor: 700 }),
        expense('c', { spent_on: '2026-05-13', amount_minor: 90000, currency: 'HUF' }),
      ],
      DAYS,
    );
    expect(group?.totals).toEqual([
      { currency: 'EUR', minor: 1200, count: 2 },
      { currency: 'HUF', minor: 90000, count: 1 },
    ]);
  });

  it('labels a date between trip days that is not a day without a day number', () => {
    expect(dayGroupTitle('2026-05-14', null)).toBe('14 May Per');
  });
});

describe('orderedTotals', () => {
  it('puts the currency with more expenses first, then by code', () => {
    const totals = orderedTotals([
      expense('a', { currency: 'TRY' }),
      expense('b', { currency: 'EUR' }),
      expense('c', { currency: 'EUR' }),
      expense('d', { currency: 'USD' }),
    ]);
    expect(totals.map((t) => t.currency)).toEqual(['EUR', 'TRY', 'USD']);
  });
});

describe('spoken forms', () => {
  it('speaks amounts without grouping dots and with the currency name', () => {
    expect(spokenMoney(125050, 'EUR')).toBe('1250,50 avro');
    expect(spokenMoney(12500, 'JPY')).toBe('12500 Japon yeni');
  });

  it('spells out unknown codes', () => {
    expect(spokenMoney(1250, 'KWD')).toBe('1,250 K W D');
  });

  it('reads & as ve', () => {
    expect(spokenCategory('Yeme & içme')).toBe('Yeme ve içme');
  });

  it('shortens long currency lists', () => {
    const totals = ['EUR', 'TRY', 'USD', 'HUF'].map((currency) => ({ currency, minor: 100 }));
    expect(formatAmountList(totals)).toMatch(/ve 2 para birimi daha$/);
  });
});

describe('money hints', () => {
  it('follows the currency digits', () => {
    expect(moneyPlaceholder('JPY')).toBe('Örn. 12.500');
    expect(moneyPlaceholder('EUR')).toBe('Örn. 1.250,50');
    expect(moneyHint('KWD')).toContain('1.250 = 1,250 KWD');
  });
});

describe('categoryForItemKind', () => {
  it('maps record kinds to a fixed category and notes to none', () => {
    expect(categoryForItemKind('meal')).toBe('food');
    expect(categoryForItemKind('place')).toBe('activities');
    expect(categoryForItemKind('note')).toBeNull();
  });
});

describe('checkAmount', () => {
  it('reads 1.250,50 on EUR and shows how it was read', () => {
    const result = checkAmount('1.250,50', 'EUR');
    expect(result.minor).toBe(125050);
    expect(result.readout).toBe('= 1.250,50 €');
  });

  it('shows no readout without a separator', () => {
    expect(checkAmount('45', 'EUR').readout).toBeNull();
  });

  it('rejects zero, empty and bad grouping with the spec copy', () => {
    expect(checkAmount('', 'EUR').error).toBe('Tutar gir.');
    expect(checkAmount('0', 'EUR').error).toBe("Tutar 0'dan büyük olmalı.");
    expect(checkAmount('12.50.0', 'EUR').error).toBe(
      'Binlik ayraçları 3 hanede bir koy (örn. 1.250.000).',
    );
    expect(checkAmount('12,5', 'JPY').error).toBe('JPY kuruşsuz girilir. Virgülden sonrasını sil.');
  });

  it('re-validates with the new currency digits', () => {
    expect(checkAmount('12,5', 'EUR').error).toBeNull();
    expect(checkAmount('12,5', 'JPY').error).not.toBeNull();
  });
});

describe('parseDateInput', () => {
  it('accepts a real date and rejects an impossible one', () => {
    expect(parseDateInput('14.05.2026')).toBe('2026-05-14');
    expect(parseDateInput('31.02.2026')).toBeNull();
    expect(parseDateInput('2026-05-14')).toBeNull();
  });
});

describe('validateExpense', () => {
  const base: ExpenseFormValues = {
    amount: '45,00',
    currency: 'EUR',
    category: 'food',
    spentOn: null,
    link: null,
    title: '',
    note: '',
  };

  it('requires a category', () => {
    const result = validateExpense({ ...base, category: null });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.category).toBe('Kategori seç.');
  });

  it('returns minor units for a valid form', () => {
    const result = validateExpense(base);
    expect(result.ok && result.value.amountMinor).toBe(4500);
  });
});

describe('currencyChoices', () => {
  it('lists used currencies first and caps at six', () => {
    expect(currencyChoices(['HUF', 'HUF', 'CZK'])).toEqual([
      'HUF',
      'CZK',
      'TRY',
      'EUR',
      'USD',
      'GBP',
    ]);
  });
});

describe('delete dialog messages', () => {
  const one = { count: 1, totals: [{ currency: 'EUR', minor: 4500 }] };
  const two = {
    count: 2,
    totals: [
      { currency: 'EUR', minor: 9000 },
      { currency: 'TRY', minor: 150000 },
    ],
  };
  const none = { count: 0, totals: [] };

  it('leaves the old wording alone when nothing is linked', () => {
    expect(itemDeleteMessage('Café Central', 0, none)).toBe(
      '"Café Central" bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.',
    );
    expect(itemDeleteMessage('Café Central', 2, none)).toMatch(/Notları da silinir\.$/);
    expect(stayDeleteMessage(0, none)).toBe(
      'Giriş ve çıkış kayıtları da silinir. Bu cihazdan ve eşitlenince diğer cihazlardan kaldırılır.',
    );
  });

  it('names linked expenses per currency and explains the keep path', () => {
    const message = itemDeleteMessage('Café Central', 0, one);
    expect(message).toContain('Bağlı 1 harcama (45,00 €) da silinir.');
    expect(message).toContain('Harcamaları koru');
    expect(itemDeleteMessage('Uçuş', 1, two)).toContain(
      'Notları ve bağlı 2 harcama (90,00 €, 1.500,00 ₺) da silinir.',
    );
  });

  it('lists stay notes and expenses in one sentence', () => {
    expect(stayDeleteMessage(2, one)).toContain(
      'Giriş ve çıkış kayıtları, 2 not ve bağlı 1 harcama (45,00 €) da silinir.',
    );
  });
});

describe('sanitizeAmountInput', () => {
  it('drops letters and symbols but keeps digits, separators and spaces', () => {
    expect(sanitizeAmountInput('12a,5€0 TL')).toBe('12,50 ');
    expect(sanitizeAmountInput('1.250,50')).toBe('1.250,50');
    expect(sanitizeAmountInput('abc')).toBe('');
    expect(sanitizeAmountInput('-5')).toBe('5');
  });
});
