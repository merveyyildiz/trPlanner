import { describe, expect, it } from 'vitest';
import { sortKeyAfter } from './sort-key.js';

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
