import { describe, expect, it } from 'vitest';
import { sortKeyAfter, sortKeyBetween } from './sort-key.js';

describe('sortKeyBetween', () => {
  it('generates a key strictly between two neighbours', () => {
    const a = sortKeyAfter(null);
    const c = sortKeyAfter(sortKeyAfter(a));
    const b = sortKeyBetween(a, c);
    expect(a < b && b < c).toBe(true);
  });

  it('handles open ends', () => {
    const a = sortKeyAfter(null);
    expect(sortKeyBetween(null, a) < a).toBe(true);
    expect(sortKeyBetween(a, null) > a).toBe(true);
    expect(sortKeyBetween(null, null)).toMatch(/^[0-9A-Za-z]+$/);
  });

  it('keeps working after many inserts at the same spot', () => {
    const lo = sortKeyAfter(null);
    let hi = sortKeyAfter(lo);
    for (let i = 0; i < 50; i += 1) {
      const mid = sortKeyBetween(lo, hi);
      expect(lo < mid && mid < hi).toBe(true);
      hi = mid;
    }
  });

  it('does not throw for equal neighbours and returns a key greater than them', () => {
    const a = sortKeyAfter(null);
    expect(sortKeyBetween(a, a) > a).toBe(true);
  });

  it('returns a key greater than `a` when neighbours are inverted', () => {
    const a = sortKeyAfter(null);
    const b = sortKeyAfter(a);
    expect(sortKeyBetween(b, a) > b).toBe(true);
  });

  it('handles null bounds alongside equal keys', () => {
    const a = sortKeyAfter(null);
    expect(sortKeyBetween(a, null) > a).toBe(true);
    expect(sortKeyBetween(null, a) < a).toBe(true);
  });
});

describe('sortKeyAfter', () => {
  it('returns a first key for an empty list', () => {
    expect(sortKeyAfter(null)).toMatch(/^[0-9A-Za-z]+$/);
  });

  it('orders strictly after the previous key', () => {
    const first = sortKeyAfter(null);
    const second = sortKeyAfter(first);
    const third = sortKeyAfter(second);
    expect(first < second).toBe(true);
    expect(second < third).toBe(true);
  });
});
