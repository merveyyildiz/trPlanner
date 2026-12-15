import { parseIsoDate, pickerStartDate, toIsoDate } from '../date-picker';

describe('trip date picker helpers', () => {
  it('parses a real date and keeps its calendar day', () => {
    const date = parseIsoDate('2026-05-12');
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(4);
    expect(date?.getDate()).toBe(12);
  });

  it('rejects text that is not a real calendar date', () => {
    expect(parseIsoDate('')).toBeNull();
    expect(parseIsoDate('12.05.2026')).toBeNull();
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('2026-13-01')).toBeNull();
  });

  it('round-trips through the picker without drifting a day', () => {
    for (const day of ['2026-01-01', '2026-03-29', '2026-10-25', '2026-12-31', '2028-02-29']) {
      const date = parseIsoDate(day);
      expect(date).not.toBeNull();
      expect(toIsoDate(date as Date)).toBe(day);
    }
  });

  it('formats the local calendar day with zero padding', () => {
    expect(toIsoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('opens on the typed date, then the fallback, then today', () => {
    expect(toIsoDate(pickerStartDate('2026-05-12', '2026-05-01'))).toBe('2026-05-12');
    expect(toIsoDate(pickerStartDate('', '2026-05-01'))).toBe('2026-05-01');
    expect(toIsoDate(pickerStartDate('oops', null))).toBe(toIsoDate(new Date()));
  });
});
