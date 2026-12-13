// Money as integer minor units (AGENTS section 7). No floats, no rounding after input, and no
// arithmetic across currencies. Phase 9a input grammar: docs/phases/09a-expenses-plan.md.

// ISO 4217 minor-unit exponents that differ from 2. Static on purpose: Intl is not reliable on
// every Hermes build. Unlisted codes use 2.
const ZERO_DECIMAL = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'UYI',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);
const THREE_DECIMAL = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
const FOUR_DECIMAL = new Set(['CLF', 'UYW']);

export function currencyFractionDigits(currency: string): number {
  const code = currency.toUpperCase();
  if (ZERO_DECIMAL.has(code)) return 0;
  if (THREE_DECIMAL.has(code)) return 3;
  if (FOUR_DECIMAL.has(code)) return 4;
  return 2;
}

/** Why an input was rejected (one UI message each). */
export type MoneyParseReason = 'chars' | 'edge' | 'grouping' | 'decimals' | 'range' | 'empty';

export type MoneyParseResult =
  { ok: true; minor: number } | { ok: false; reason: MoneyParseReason };

const fail = (reason: MoneyParseReason): MoneyParseResult => ({ ok: false, reason });
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
// Space, NBSP (U+00A0) and narrow NBSP (U+202F), written as escapes so lint stays quiet.
const SPACES = new RegExp('[\\s\\u00A0\\u202F]', 'g');

// Digits only; the first group has 1-3 digits (no leading zero, so "0.500" is not 500) and every
// later group exactly 3.
function groupsToDigits(groups: readonly string[]): string | null {
  const [first, ...rest] = groups;
  if (first === undefined || first.length < 1 || first.length > 3) return null;
  if (first.length > 1 && first.startsWith('0')) return null;
  if (first === '0' && rest.length > 0) return null;
  if (rest.some((g) => g.length !== 3)) return null;
  return groups.join('');
}

function toResult(wholeDigits: string, fraction: string, digits: number): MoneyParseResult {
  if (fraction.length > digits) return fail('decimals');
  const minor = BigInt(wholeDigits + fraction.padEnd(digits, '0'));
  return minor <= MAX_SAFE ? { ok: true, minor: Number(minor) } : fail('range');
}

/**
 * Parse a user-typed amount into integer minor units. Spaces (incl. NBSP and narrow NBSP) are
 * ignored. Rules per separator shape:
 * - none: whole units;
 * - both `.` and `,`: the last separator is the decimal mark, the other is grouping;
 * - one kind used more than once: grouping, no decimals;
 * - one separator followed by exactly 3 digits when the currency has != 3 decimals: grouping;
 * - otherwise one separator is the decimal mark.
 * Grouping must be well formed. More decimals than the currency has is rejected, never rounded.
 * Failure reasons: empty, chars (anything but digits . , spaces), edge (leading/trailing/double
 * separator), grouping, decimals (too many), range (above MAX_SAFE_INTEGER).
 */
export function parseMoneyInput(text: string, currency: string): MoneyParseResult {
  const digits = currencyFractionDigits(currency);
  const cleaned = text.replace(SPACES, '');
  if (cleaned === '') return fail('empty');
  if (!/^[\d.,]+$/.test(cleaned)) return fail('chars');
  if (!/^\d+(?:[.,]\d+)*$/.test(cleaned)) return fail('edge');

  const seps: string[] = cleaned.match(/[.,]/g) ?? [];
  if (seps.length === 0) return toResult(cleaned, '', digits);

  const last = seps[seps.length - 1] as string;
  const other = last === '.' ? ',' : '.';

  if (seps.includes(other)) {
    // The decimal mark appears exactly once (it is the last separator) and everything before it
    // is grouping of the other kind.
    if (seps.filter((s) => s === last).length !== 1) return fail('grouping');
    const at = cleaned.lastIndexOf(last);
    const whole = groupsToDigits(cleaned.slice(0, at).split(other));
    if (whole === null) return fail('grouping');
    return toResult(whole, cleaned.slice(at + 1), digits);
  }

  const parts = cleaned.split(last);
  if (seps.length > 1) {
    const whole = groupsToDigits(parts);
    return whole === null ? fail('grouping') : toResult(whole, '', digits);
  }

  const [intPart, fraction] = parts as [string, string];
  if (fraction.length === 3 && digits !== 3) {
    const whole = groupsToDigits([intPart, fraction]);
    return whole === null ? fail('grouping') : toResult(whole, '', digits);
  }
  return toResult(intPart, fraction, digits);
}

/**
 * Typed amount (or a number) to integer minor units; null when invalid. A string goes through
 * `parseMoneyInput` (no rounding). The number overload keeps its old half-up rounding, because a
 * number has already lost its typed form.
 */
export function toMinorUnits(amount: string | number, currency: string): number | null {
  if (typeof amount === 'string') {
    const result = parseMoneyInput(amount, currency);
    return result.ok ? result.minor : null;
  }
  const digits = currencyFractionDigits(currency);
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amount.toFixed(digits + 2));
  if (!match) return null;
  const fraction = (match[2] ?? '').padEnd(digits + 1, '0');
  let minor = BigInt((match[1] as string) + fraction.slice(0, digits));
  if (Number(fraction.charAt(digits)) >= 5) minor += 1n;
  return minor <= MAX_SAFE ? Number(minor) : null;
}

/** Plain decimal string for display input, e.g. 1250 USD -> "12.50", 500 JPY -> "500". */
export function fromMinorUnits(minor: number, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const sign = minor < 0 ? '-' : '';
  const padded = String(Math.abs(minor)).padStart(digits + 1, '0');
  if (digits === 0) return `${sign}${padded}`;
  return `${sign}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

/**
 * Exact sum of integer minor units of ONE currency (the caller groups by currency first).
 * Accumulates in BigInt and throws if an input is not a safe integer or the result exceeds
 * `Number.MAX_SAFE_INTEGER`, so a total can never be silently wrong.
 */
export function sumMinor(values: readonly number[]): number {
  let total = 0n;
  for (const v of values) {
    if (!Number.isSafeInteger(v)) throw new RangeError('sumMinor: not a safe integer');
    total += BigInt(v);
  }
  if (total > MAX_SAFE || total < -MAX_SAFE) throw new RangeError('sumMinor: total out of range');
  return Number(total);
}
