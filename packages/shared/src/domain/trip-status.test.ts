import { describe, expect, it } from 'vitest';
import type { IanaZone, IsoDate } from '../branded-types.js';
import { todayIn, tripStatus } from './trip-status.js';

const d = (value: string): IsoDate => value as IsoDate;
const zone = (value: string): IanaZone => value as IanaZone;

describe('todayIn', () => {
  it('returns the calendar date in the requested zone, not UTC', () => {
    const now = new Date('2026-06-10T23:00:00Z');
    expect(todayIn(zone('Pacific/Auckland'), now)).toBe('2026-06-11');
    expect(todayIn(zone('America/Los_Angeles'), now)).toBe('2026-06-10');
  });

  it('handles a 45-minute offset zone', () => {
    // 18:30Z is 00:15 the next day in Kathmandu (+05:45).
    expect(todayIn(zone('Asia/Kathmandu'), new Date('2026-06-10T18:30:00Z'))).toBe('2026-06-11');
  });
});

describe('tripStatus', () => {
  const istanbul = zone('Europe/Istanbul');
  const now = new Date('2026-06-10T12:00:00Z');

  it('is upcoming before the start date', () => {
    expect(tripStatus(d('2026-06-11'), d('2026-06-15'), istanbul, now)).toBe('upcoming');
  });

  it('is ongoing on the start date and on the end date', () => {
    expect(tripStatus(d('2026-06-10'), d('2026-06-15'), istanbul, now)).toBe('ongoing');
    expect(tripStatus(d('2026-06-05'), d('2026-06-10'), istanbul, now)).toBe('ongoing');
  });

  it('is past after the end date', () => {
    expect(tripStatus(d('2026-06-01'), d('2026-06-09'), istanbul, now)).toBe('past');
  });

  it('is undated when either date is missing', () => {
    expect(tripStatus(null, null, istanbul, now)).toBe('undated');
    expect(tripStatus(d('2026-06-01'), null, istanbul, now)).toBe('undated');
    expect(tripStatus(null, d('2026-06-01'), istanbul, now)).toBe('undated');
  });

  it('evaluates today in the trip zone when it differs from the device/UTC zone', () => {
    // 23:00Z on June 10: still June 10 in Los Angeles, already June 11 in Auckland.
    const instant = new Date('2026-06-10T23:00:00Z');
    expect(tripStatus(d('2026-06-11'), d('2026-06-12'), zone('Pacific/Auckland'), instant)).toBe(
      'ongoing',
    );
    expect(tripStatus(d('2026-06-11'), d('2026-06-12'), zone('America/Los_Angeles'), instant)).toBe(
      'upcoming',
    );
  });

  it('flips from ongoing to past exactly at local midnight of the trip zone', () => {
    const end = d('2026-06-10');
    // Istanbul is UTC+3: 20:59Z is 23:59 local, 21:00Z is 00:00 the next day.
    expect(tripStatus(d('2026-06-08'), end, istanbul, new Date('2026-06-10T20:59:00Z'))).toBe(
      'ongoing',
    );
    expect(tripStatus(d('2026-06-08'), end, istanbul, new Date('2026-06-10T21:00:00Z'))).toBe(
      'past',
    );
  });
});
