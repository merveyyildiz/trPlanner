import { describe, expect, it } from 'vitest';
import { isIanaZone } from './branded-types.js';

describe('isIanaZone', () => {
  it('accepts canonical Region/City zones', () => {
    for (const z of [
      'Europe/Istanbul',
      'Asia/Kathmandu',
      'America/St_Johns',
      'America/Argentina/Buenos_Aires',
    ]) {
      expect(isIanaZone(z)).toBe(true);
    }
  });

  it('accepts legacy tzdb names that older data may hold', () => {
    for (const z of ['CET', 'EST', 'GMT', 'Etc/UTC', 'Etc/GMT+3', 'UTC']) {
      expect(isIanaZone(z)).toBe(true);
    }
  });

  it('rejects raw UTC offsets', () => {
    for (const z of ['+03:00', '-05', '-0500', 'UTC+3', 'GMT-5', 'UTC+03:00']) {
      expect(isIanaZone(z)).toBe(false);
    }
  });

  it('rejects empty and unknown names', () => {
    for (const z of ['', 'Mars/Olympus', 'not a zone']) {
      expect(isIanaZone(z)).toBe(false);
    }
  });
});
