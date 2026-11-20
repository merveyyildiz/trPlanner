import { describe, it, expect } from 'vitest';
import { toInstant, fromInstant, durationMinutes, todayIn, addDays } from './conversions.js';
import type { IanaZone, IsoDate, LocalDateTime } from '../branded-types.js';

const tz = (s: string) => s as IanaZone;
const local = (s: string) => s as LocalDateTime;
const date = (s: string) => s as IsoDate;

describe('toInstant / fromInstant round-trip', () => {
  it('converts a normal time in Europe/Istanbul', () => {
    const result = toInstant(local('2026-07-15T14:30'), tz('Europe/Istanbul'));
    expect(result.wasAdjusted).toBe(false);
    const back = fromInstant(result.instant, tz('Europe/Istanbul'));
    expect(back).toBe('2026-07-15T14:30');
  });

  it('converts across device != trip timezone', () => {
    const result = toInstant(local('2026-07-15T14:30'), tz('Europe/Istanbul'));
    const inLA = fromInstant(result.instant, tz('America/Los_Angeles'));
    expect(inLA).not.toBe('2026-07-15T14:30');
  });
});

describe('DST gap (spring forward) — resolve forward policy', () => {
  // Europe/Berlin: last Sunday of March, clocks go 02:00 → 03:00
  // 2026-03-29 is the last Sunday of March 2026
  it('resolves 02:30 Berlin forward to 03:30 and flags wasAdjusted', () => {
    const result = toInstant(local('2026-03-29T02:30'), tz('Europe/Berlin'));
    expect(result.wasAdjusted).toBe(true);
    const back = fromInstant(result.instant, tz('Europe/Berlin'));
    expect(back).toBe('2026-03-29T03:30');
  });

  it('02:00 exactly in the gap is also adjusted', () => {
    const result = toInstant(local('2026-03-29T02:00'), tz('Europe/Berlin'));
    expect(result.wasAdjusted).toBe(true);
  });

  it('03:00 (after gap) is NOT adjusted', () => {
    const result = toInstant(local('2026-03-29T03:00'), tz('Europe/Berlin'));
    expect(result.wasAdjusted).toBe(false);
  });
});

describe('DST overlap (fall back)', () => {
  // Europe/Berlin: last Sunday of October, clocks go 03:00 → 02:00
  // 2026-10-25 is the last Sunday of October 2026
  it('02:30 during overlap resolves to earlier occurrence', () => {
    const result = toInstant(local('2026-10-25T02:30'), tz('Europe/Berlin'));
    expect(result.wasAdjusted).toBe(false);
    // 02:30 CEST (+02:00) = 00:30Z; the later 02:30 CET would be 01:30Z.
    expect(result.instant).toBe('2026-10-25T00:30:00.000Z');
  });

  it('resolves the overlap the same way whatever the device timezone is', () => {
    // Regression: TZDate picked the later occurrence when the device zone was UTC.
    expect(toInstant(local('2026-11-01T01:30'), tz('America/New_York')).instant).toBe(
      '2026-11-01T05:30:00.000Z',
    );
  });
});

describe('cross-zone transport duration', () => {
  it('Istanbul 22:30 → Budapest 23:10 same date', () => {
    const mins = durationMinutes(
      local('2026-07-15T22:30'),
      tz('Europe/Istanbul'),
      local('2026-07-15T23:10'),
      tz('Europe/Budapest'),
    );
    // Istanbul is UTC+3, Budapest is UTC+2 in summer
    // 22:30 UTC+3 = 19:30 UTC; 23:10 UTC+2 = 21:10 UTC → 100 min
    expect(mins).toBe(100);
  });

  it('overnight flight +1 day arrival', () => {
    const mins = durationMinutes(
      local('2026-07-15T23:00'),
      tz('Europe/Istanbul'),
      local('2026-07-16T02:30'),
      tz('Europe/Budapest'),
    );
    // 23:00 UTC+3 = 20:00 UTC; 02:30+1 UTC+2 = 00:30 UTC → 270 min (4.5h)
    expect(mins).toBe(270);
  });

  it('westbound: arrival "before" departure locally', () => {
    const mins = durationMinutes(
      local('2026-07-15T10:00'),
      tz('Europe/London'),
      local('2026-07-15T12:30'),
      tz('America/New_York'),
    );
    // 10:00 UTC+1(BST) = 09:00 UTC; 12:30 UTC-4(EDT) = 16:30 UTC → 450 min (7.5h)
    expect(mins).toBe(450);
  });
});

describe('half-hour and 45-min zones', () => {
  it('Asia/Kolkata (UTC+5:30)', () => {
    const result = toInstant(local('2026-07-15T12:00'), tz('Asia/Kolkata'));
    expect(result.wasAdjusted).toBe(false);
    const back = fromInstant(result.instant, tz('Asia/Kolkata'));
    expect(back).toBe('2026-07-15T12:00');
  });

  it('Asia/Kathmandu (UTC+5:45)', () => {
    const result = toInstant(local('2026-07-15T12:00'), tz('Asia/Kathmandu'));
    expect(result.wasAdjusted).toBe(false);
    const back = fromInstant(result.instant, tz('Asia/Kathmandu'));
    expect(back).toBe('2026-07-15T12:00');
  });

  it('duration across Kolkata→Kathmandu', () => {
    const mins = durationMinutes(
      local('2026-07-15T12:00'),
      tz('Asia/Kolkata'),
      local('2026-07-15T12:15'),
      tz('Asia/Kathmandu'),
    );
    // Kolkata 12:00 UTC+5:30 = 06:30 UTC; Kathmandu 12:15 UTC+5:45 = 06:30 UTC → 0 min
    expect(mins).toBe(0);
  });
});

describe('date line', () => {
  it('Auckland ↔ Honolulu', () => {
    const mins = durationMinutes(
      local('2026-07-16T08:00'),
      tz('Pacific/Auckland'),
      local('2026-07-15T14:00'),
      tz('Pacific/Honolulu'),
    );
    // Auckland 08:00 UTC+12 = Jul 15 20:00 UTC; Honolulu 14:00 UTC-10 = Jul 16 00:00 UTC → 240 min
    expect(mins).toBe(240);
  });
});

describe('midnight boundaries', () => {
  it('item at 23:59', () => {
    const result = toInstant(local('2026-07-15T23:59'), tz('Europe/Istanbul'));
    expect(result.wasAdjusted).toBe(false);
  });

  it('item at 00:00', () => {
    const result = toInstant(local('2026-07-16T00:00'), tz('Europe/Istanbul'));
    expect(result.wasAdjusted).toBe(false);
  });
});

describe('addDays', () => {
  it('adds days to a date without timezone issues', () => {
    expect(addDays(date('2026-07-15'), 1)).toBe('2026-07-16');
    expect(addDays(date('2026-07-15'), -1)).toBe('2026-07-14');
    expect(addDays(date('2026-12-31'), 1)).toBe('2027-01-01');
  });

  it('handles DST boundary dates correctly', () => {
    expect(addDays(date('2026-03-28'), 1)).toBe('2026-03-29');
    expect(addDays(date('2026-03-29'), 1)).toBe('2026-03-30');
  });
});

describe('todayIn', () => {
  it('returns a valid ISO date string', () => {
    const today = todayIn(tz('Europe/Istanbul'));
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
