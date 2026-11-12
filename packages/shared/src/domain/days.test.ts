import { describe, expect, it } from 'vitest';
import type { IanaZone, IsoDate } from '../branded-types.js';
import { computeDayChanges, generateDays } from './days.js';

const d = (value: string): IsoDate => value as IsoDate;
const BUDAPEST = 'Europe/Budapest' as IanaZone;

describe('generateDays', () => {
  it('returns a single day when start equals end', () => {
    expect(generateDays(d('2026-05-02'), d('2026-05-02'), BUDAPEST)).toEqual([
      { date: '2026-05-02', timezone: BUDAPEST },
    ]);
  });

  it('returns a 1-day trip as exactly one entry', () => {
    expect(generateDays(d('2026-12-31'), d('2026-12-31'), BUDAPEST)).toHaveLength(1);
  });

  it('generates 30 consecutive days across a month boundary', () => {
    const days = generateDays(d('2026-04-20'), d('2026-05-19'), BUDAPEST);
    expect(days).toHaveLength(30);
    expect(days[0]?.date).toBe('2026-04-20');
    expect(days[10]?.date).toBe('2026-04-30');
    expect(days[11]?.date).toBe('2026-05-01');
    expect(days[29]?.date).toBe('2026-05-19');
    expect(days.every((day) => day.timezone === BUDAPEST)).toBe(true);
  });

  it('does not skip or repeat a date across the spring DST change', () => {
    const days = generateDays(d('2026-03-27'), d('2026-03-31'), BUDAPEST).map((x) => x.date);
    expect(days).toEqual(['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31']);
  });

  it('does not skip or repeat a date across the autumn DST change', () => {
    const days = generateDays(d('2026-10-24'), d('2026-10-27'), BUDAPEST).map((x) => x.date);
    expect(days).toEqual(['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27']);
  });

  it('handles a leap day', () => {
    const days = generateDays(d('2028-02-28'), d('2028-03-01'), BUDAPEST).map((x) => x.date);
    expect(days).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });

  it('returns no days when the range is inverted', () => {
    expect(generateDays(d('2026-05-03'), d('2026-05-02'), BUDAPEST)).toEqual([]);
  });
});

describe('computeDayChanges', () => {
  const existing = [d('2026-05-01'), d('2026-05-02'), d('2026-05-03')];

  it('reports nothing when the range is unchanged', () => {
    expect(computeDayChanges(existing, d('2026-05-01'), d('2026-05-03'))).toEqual({
      daysToAdd: [],
      daysToRemove: [],
    });
  });

  it('adds days when the range is extended at both ends', () => {
    expect(computeDayChanges(existing, d('2026-04-29'), d('2026-05-05'))).toEqual({
      daysToAdd: ['2026-04-29', '2026-04-30', '2026-05-04', '2026-05-05'],
      daysToRemove: [],
    });
  });

  it('removes days when the range is shrunk', () => {
    expect(computeDayChanges(existing, d('2026-05-02'), d('2026-05-02'))).toEqual({
      daysToAdd: [],
      daysToRemove: ['2026-05-01', '2026-05-03'],
    });
  });

  it('adds and removes when the range is shifted', () => {
    expect(computeDayChanges(existing, d('2026-05-03'), d('2026-05-05'))).toEqual({
      daysToAdd: ['2026-05-04', '2026-05-05'],
      daysToRemove: ['2026-05-01', '2026-05-02'],
    });
  });

  it('adds every day when there are no existing days', () => {
    expect(computeDayChanges([], d('2026-05-01'), d('2026-05-02'))).toEqual({
      daysToAdd: ['2026-05-01', '2026-05-02'],
      daysToRemove: [],
    });
  });
});
