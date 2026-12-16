import { daysBetween, filterTrips, tripLengthDays, tripProgressLabel } from '../trip-card-model';

const trip = (start: string | null, end: string | null) => ({
  start_date: start,
  end_date: end,
  primary_timezone: 'Europe/Rome',
});

describe('trip card model', () => {
  it('counts days across month ends', () => {
    expect(daysBetween('2025-06-28', '2025-07-02')).toBe(4);
  });

  it('counts trip length with both ends', () => {
    expect(tripLengthDays(trip('2025-06-14', '2025-06-24'))).toBe(11);
    expect(tripLengthDays(trip(null, null))).toBeNull();
  });

  it('labels the current day of an ongoing trip in the trip zone', () => {
    const now = new Date('2025-06-16T10:00:00Z');
    expect(tripProgressLabel(trip('2025-06-14', '2025-06-24'), now)).toBe('3. gün');
  });

  it('labels days left for an upcoming trip, nothing for past or undated', () => {
    const now = new Date('2025-06-16T10:00:00Z');
    expect(tripProgressLabel(trip('2025-07-12', '2025-07-20'), now)).toBe('26 gün kaldı');
    expect(tripProgressLabel(trip('2025-05-01', '2025-05-05'), now)).toBeNull();
    expect(tripProgressLabel(trip(null, null), now)).toBeNull();
  });

  it('uses the trip zone, not the clock zone, at the day boundary', () => {
    // 23:30 UTC on the 15th is already the 16th in Rome (UTC+2).
    const now = new Date('2025-06-15T23:30:00Z');
    expect(tripProgressLabel(trip('2025-06-14', '2025-06-24'), now)).toBe('3. gün');
  });

  it('filters by status; undated trips only appear under all', () => {
    const now = new Date('2025-06-16T10:00:00Z');
    const list = [
      trip('2025-06-14', '2025-06-24'),
      trip('2025-07-12', '2025-07-20'),
      trip('2025-05-01', '2025-05-05'),
      trip(null, null),
    ];
    expect(filterTrips(list, 'all', now)).toHaveLength(4);
    expect(filterTrips(list, 'ongoing', now)).toEqual([list[0]]);
    expect(filterTrips(list, 'upcoming', now)).toEqual([list[1]]);
    expect(filterTrips(list, 'past', now)).toEqual([list[2]]);
  });
});
