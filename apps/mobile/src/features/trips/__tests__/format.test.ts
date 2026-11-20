import { formatDate, formatDateRange, formatWeekday } from '../format';
import { findCityById } from '@trplanner/shared';

import { cityOfDestination, searchCityOptions, validateTripForm } from '../trip-form';
import type { Destination } from '../trip-types';
import { formatRelativeTime } from '@/features/sync/relative-time';

describe('date formatting', () => {
  it('formats calendar dates from their parts', () => {
    expect(formatDate('2026-05-02')).toBe('2 May 2026');
    expect(formatDate('2026-12-31', false)).toBe('31 Ara');
  });

  it('computes the weekday of a calendar date', () => {
    expect(formatWeekday('2026-05-02')).toBe('Cmt');
    expect(formatWeekday('2026-05-04')).toBe('Pzt');
  });

  it('collapses the year when a range stays inside one year', () => {
    expect(formatDateRange('2026-05-02', '2026-05-09')).toBe('2 May – 9 May 2026');
    expect(formatDateRange('2026-12-30', '2027-01-02')).toBe('30 Ara 2026 – 2 Oca 2027');
  });

  it('handles missing dates', () => {
    expect(formatDateRange(null, null)).toBe('Tarih belirlenmedi');
    expect(formatDateRange('2026-05-02', null)).toContain('2 May 2026');
  });

  it('returns unparseable input unchanged instead of throwing', () => {
    expect(formatDate('soon')).toBe('soon');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-05-02T12:00:00.000Z');
  const ago = (ms: number): Date => new Date(now.getTime() - ms);

  it('uses coarse Turkish units', () => {
    expect(formatRelativeTime(ago(10_000), now)).toBe('az önce');
    expect(formatRelativeTime(ago(5 * 60_000), now)).toBe('5 dk önce');
    expect(formatRelativeTime(ago(3 * 3_600_000), now)).toBe('3 sa önce');
    expect(formatRelativeTime(ago(2 * 86_400_000), now)).toBe('2 gün önce');
  });

  it('never shows a negative duration when the clock moved back', () => {
    expect(formatRelativeTime(new Date(now.getTime() + 60_000), now)).toBe('az önce');
  });
});

describe('validateTripForm', () => {
  const rome = findCityById('it-rome');
  if (rome === undefined) throw new Error('fixture city missing');
  const valid = {
    name: 'Rome',
    startDate: '2026-05-01',
    endDate: '2026-05-04',
    city: rome,
  };

  it('accepts a complete form and trims input', () => {
    const result = validateTripForm({ ...valid, name: '  Rome ' });
    expect(result).toEqual({
      ok: true,
      value: { name: 'Rome', startDate: '2026-05-01', endDate: '2026-05-04', city: rome },
    });
  });

  it('treats empty dates as unset', () => {
    const result = validateTripForm({ ...valid, startDate: '', endDate: '' });
    expect(result.ok && result.value.startDate).toBeNull();
  });

  it('requires a name', () => {
    const result = validateTripForm({ ...valid, name: '   ' });
    expect(!result.ok && result.errors.name).toBeDefined();
  });

  it('rejects an end date before the start date', () => {
    const result = validateTripForm({ ...valid, endDate: '2026-04-30' });
    expect(!result.ok && result.errors.endDate).toBeDefined();
  });

  it('rejects impossible calendar dates', () => {
    const result = validateTripForm({ ...valid, startDate: '2026-02-30' });
    expect(!result.ok && result.errors.startDate).toBeDefined();
  });

  it('requires a destination city for a new trip', () => {
    const result = validateTripForm({ ...valid, city: null });
    expect(!result.ok && result.errors.city).toBe('Gideceğin şehri seç.');
  });

  it('lets an existing trip without a known city keep its stored zone', () => {
    const result = validateTripForm({ ...valid, city: null }, 'edit');
    expect(result.ok && result.value.city).toBeNull();
  });
});

describe('city helpers', () => {
  it('finds cities regardless of Turkish diacritics and case', () => {
    expect(searchCityOptions('istanbul')[0]?.timezone).toBe('Europe/Istanbul');
    expect(searchCityOptions('ISTANBUL')[0]?.id).toBe(searchCityOptions('İstanbul')[0]?.id);
  });

  it('shows no options for empty text and none for an unknown city', () => {
    expect(searchCityOptions('   ')).toEqual([]);
    expect(searchCityOptions('zzzzqqq')).toEqual([]);
  });

  it('recovers the city a destination was created from', () => {
    const rome = findCityById('it-rome');
    const destination = {
      name: rome?.name ?? '',
      country_code: 'IT',
      timezone: 'Europe/Rome',
    } as Destination;
    expect(cityOfDestination(destination)?.id).toBe('it-rome');
    expect(cityOfDestination({ ...destination, name: 'Nowhere' })).toBeNull();
    expect(cityOfDestination(undefined)).toBeNull();
  });
});
