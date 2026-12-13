import { describe, expect, it } from 'vitest';
import {
  currencyFractionDigits,
  fromMinorUnits,
  parseMoneyInput,
  sumMinor,
  toMinorUnits,
} from './money.js';

describe('currencyFractionDigits', () => {
  it.each([
    ['JPY', 0],
    ['KRW', 0],
    ['EUR', 2],
    ['unknown', 2],
    ['KWD', 3],
    ['bhd', 3],
    ['CLF', 4],
    ['UYW', 4],
  ])('%s -> %i', (code, digits) => {
    expect(currencyFractionDigits(code)).toBe(digits);
  });
});

describe('parseMoneyInput - the plan table', () => {
  it.each([
    ['12500', 'JPY', 12500],
    ['1.250,50', 'EUR', 125050],
    ['1,250.50', 'USD', 125050],
    ['1.250.000', 'IDR', 125000000],
    ['1,250,000', 'USD', 125000000],
    ['12.500', 'JPY', 12500],
    ['1.250', 'EUR', 125000],
    ['12,500', 'USD', 1250000],
    ['12,5', 'EUR', 1250],
    ['12.50', 'EUR', 1250],
    ['1.250', 'KWD', 1250],
    ['1.250,000', 'KWD', 1250000],
    ['1250', 'KWD', 1250000],
    ['1.250.000', 'JPY', 1250000],
    ['0,5', 'EUR', 50],
    ['0', 'EUR', 0],
    ['007', 'EUR', 700],
  ])('%s %s -> %i', (text, currency, minor) => {
    expect(parseMoneyInput(text, currency)).toEqual({ ok: true, minor });
  });

  it.each([
    ['12.3456', 'CLF', 123456],
    ['1', 'CLF', 10000],
    ['0.001', 'KWD', 1],
    ['12,345', 'KWD', 12345],
    ['1.234', 'KWD', 1234],
  ])('d=3/4: %s %s -> %i', (text, currency, minor) => {
    expect(parseMoneyInput(text, currency)).toEqual({ ok: true, minor });
  });

  it('removes spaces, NBSP and narrow NBSP', () => {
    expect(parseMoneyInput(' 1 250,50 ', 'EUR')).toEqual({ ok: true, minor: 125050 });
    expect(parseMoneyInput('1 250,50', 'EUR')).toEqual({ ok: true, minor: 125050 });
    expect(parseMoneyInput('1 250,50', 'EUR')).toEqual({ ok: true, minor: 125050 });
  });
});

describe('parseMoneyInput - rejection reasons', () => {
  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['-5', 'chars'],
    ['+5', 'chars'],
    ['abc', 'chars'],
    ['1e3', 'chars'],
    ['12 EUR', 'chars'],
    ['.5', 'edge'],
    [',5', 'edge'],
    ['5.', 'edge'],
    ['5,', 'edge'],
    ['1..5', 'edge'],
    ['1.,5', 'edge'],
    ['12.50.0', 'grouping'],
    ['1.2.3', 'grouping'],
    ['1.2345.678', 'grouping'],
    ['1234.567', 'grouping'],
    ['0.500', 'grouping'],
    ['0,500', 'grouping'],
    ['01.500', 'grouping'],
    ['1,2.3,4', 'grouping'],
    ['1.250,50.3', 'grouping'],
    ['12,5.000', 'grouping'],
    ['1,250.50,5', 'grouping'],
  ] as const)('%j -> %s', (text, reason) => {
    expect(parseMoneyInput(text, 'EUR')).toEqual({ ok: false, reason });
  });

  it.each([
    ['12.50', 'JPY'],
    ['12,5', 'JPY'],
    ['1.250,505', 'EUR'],
    ['1.2345', 'KWD'],
    ['1.23456', 'CLF'],
    ['1,250.567', 'USD'],
  ])('too many decimals, never rounded: %s %s', (text, currency) => {
    expect(parseMoneyInput(text, currency)).toEqual({ ok: false, reason: 'decimals' });
  });

  it('above MAX_SAFE_INTEGER is range', () => {
    expect(parseMoneyInput('99999999999999999999', 'USD')).toEqual({ ok: false, reason: 'range' });
    expect(parseMoneyInput('90071992547409.92', 'USD')).toEqual({ ok: false, reason: 'range' });
    expect(parseMoneyInput('90071992547409.91', 'USD')).toEqual({
      ok: true,
      minor: 9007199254740991,
    });
  });
});

describe('toMinorUnits', () => {
  it('delegates strings to the parser', () => {
    expect(toMinorUnits('12.500', 'JPY')).toBe(12500);
    expect(toMinorUnits('1.250,50', 'EUR')).toBe(125050);
    expect(toMinorUnits('12.50', 'JPY')).toBeNull();
    expect(toMinorUnits('abc', 'EUR')).toBeNull();
  });

  it('keeps the number overload (half-up)', () => {
    expect(toMinorUnits(1.005, 'EUR')).toBe(101);
    expect(toMinorUnits(12, 'JPY')).toBe(12);
  });
});

describe('fromMinorUnits round trip through the parser', () => {
  it.each([
    ['EUR', [0, 1, 99, 100, 1250, 125050, 123456789, 9007199254740990]],
    ['JPY', [0, 5, 500, 12500, 1250000, 9007199254740991]],
    ['KWD', [0, 1, 999, 1000, 1234, 12345678]],
    ['CLF', [0, 1, 9999, 10000, 123456, 99999999]],
  ] as const)('%s', (currency, values) => {
    for (const minor of values) {
      expect(parseMoneyInput(fromMinorUnits(minor, currency), currency)).toEqual({
        ok: true,
        minor,
      });
    }
  });
});

describe('sumMinor', () => {
  it('sums exactly', () => {
    expect(sumMinor([])).toBe(0);
    expect(sumMinor([1, 2, 3])).toBe(6);
    expect(sumMinor([Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 5])).toBe(5);
  });

  it('throws on overflow or non-integers instead of returning a wrong total', () => {
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
    expect(() => sumMinor([1.5])).toThrow(RangeError);
    expect(() => sumMinor([Number.NaN])).toThrow(RangeError);
  });
});
