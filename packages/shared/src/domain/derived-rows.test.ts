import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IsoDate } from '../branded-types.js';
import {
  arrivalRowFor,
  mergeDerivedRows,
  nightsWithoutStay,
  stayNights,
  stayRowsForDay,
  type ArrivalItem,
  type ArrivalTransport,
  type DerivedPlacement,
  type MergedRow,
  type StayLike,
} from './derived-rows.js';

const day = (date: string): IsoDate => date as IsoDate;
const utc = (iso: string): number => Date.parse(iso);

function leg(
  start: [string, string] | null,
  end: [string, string] | null,
  id = 'item-1',
): ArrivalItem {
  return {
    id,
    start_local: start?.[0] ?? null,
    start_tz: start?.[1] ?? null,
    end_local: end?.[0] ?? null,
    end_tz: end?.[1] ?? null,
  };
}

const transport: ArrivalTransport = {
  id: 'item-1',
  mode: 'flight',
  carrier: 'Turkish Airlines',
  number: 'TK1035',
  from_name: null,
  to_name: null,
  from_code: 'IST',
  to_code: 'BUD',
};

describe('arrivalRowFor', () => {
  it('returns no row when the arrival is on the departure date (IST 22:30 -> BUD 23:10)', () => {
    const item = leg(
      ['2026-05-14T22:30', 'Europe/Istanbul'],
      ['2026-05-14T23:10', 'Europe/Budapest'],
    );
    expect(arrivalRowFor(item, transport)).toBeNull();
  });

  it('shows +1 on the next day for an overnight long-haul with cross-zone duration', () => {
    const row = arrivalRowFor(
      leg(['2026-05-14T23:50', 'Europe/Istanbul'], ['2026-05-15T05:30', 'America/New_York']),
      transport,
    );
    expect(row).toMatchObject({
      kind: 'arrival',
      itemId: 'item-1',
      rowId: 'arrival:item-1',
      date: '2026-05-15',
      departureDate: '2026-05-14',
      dayOffset: 1,
      arrivalLocal: '2026-05-15T05:30',
      arrivalTz: 'America/New_York',
      durationMinutes: 760,
      arrivesBeforeDepartureLocally: false,
      transport,
    });
    expect(row?.instantMs).toBe(utc('2026-05-15T09:30:00Z'));
  });

  it('supports +2', () => {
    const row = arrivalRowFor(
      leg(['2026-05-14T22:00', 'Europe/London'], ['2026-05-16T06:00', 'Asia/Tokyo']),
      null,
    );
    expect(row?.dayOffset).toBe(2);
    expect(row?.date).toBe('2026-05-16');
    expect(row?.transport).toBeNull();
  });

  it('puts a westbound arrival before the departure on the EARLIER day (Auckland -> Honolulu, -1)', () => {
    // 05:00 NZST May 11 = 17:00Z May 10; lands 15:00 HST May 10 = 01:00Z May 11 (8 h flight).
    const row = arrivalRowFor(
      leg(['2026-05-11T05:00', 'Pacific/Auckland'], ['2026-05-10T15:00', 'Pacific/Honolulu']),
      transport,
    );
    expect(row).toMatchObject({
      date: '2026-05-10',
      departureDate: '2026-05-11',
      dayOffset: -1,
      durationMinutes: 480,
      arrivesBeforeDepartureLocally: true,
    });
  });

  it('flags a same-date westbound arrival that is earlier on the clock but needs no row (London -> New York)', () => {
    const item = leg(
      ['2026-05-14T10:00', 'Europe/London'],
      ['2026-05-14T12:30', 'America/New_York'],
    );
    expect(arrivalRowFor(item, transport)).toBeNull();
  });

  it('returns null for untimed items, or when only the departure is known', () => {
    expect(arrivalRowFor(leg(null, null), transport)).toBeNull();
    expect(arrivalRowFor(leg(['2026-05-14T10:00', 'Europe/Rome'], null), transport)).toBeNull();
  });

  it('resolves an arrival inside a DST gap forward (Berlin 2026-03-29 02:30 -> 03:30)', () => {
    const row = arrivalRowFor(
      leg(['2026-03-28T23:00', 'Europe/Berlin'], ['2026-03-29T02:30', 'Europe/Berlin']),
      null,
    );
    expect(row?.instantMs).toBe(utc('2026-03-29T01:30:00Z'));
    expect(row?.durationMinutes).toBe(210);
    expect(row?.dayOffset).toBe(1);
  });

  it('resolves an ambiguous arrival to the earlier occurrence (Berlin 2026-10-25 02:30)', () => {
    const row = arrivalRowFor(
      leg(['2026-10-24T22:00', 'Europe/Berlin'], ['2026-10-25T02:30', 'Europe/Berlin']),
      null,
    );
    expect(row?.instantMs).toBe(utc('2026-10-25T00:30:00Z'));
    expect(row?.durationMinutes).toBe(270);
  });

  it('handles 45-minute and 30-minute zones (Kathmandu -> Kolkata)', () => {
    // 23:30 NPT (+5:45) = 17:45Z; 00:15 IST (+5:30) next day = 18:45Z.
    const row = arrivalRowFor(
      leg(['2026-05-14T23:30', 'Asia/Kathmandu'], ['2026-05-15T00:15', 'Asia/Kolkata']),
      null,
    );
    expect(row?.durationMinutes).toBe(60);
    expect(row?.dayOffset).toBe(1);
  });

  it('treats 23:59 and 00:00 as different local dates', () => {
    expect(
      arrivalRowFor(
        leg(['2026-05-14T20:00', 'Europe/Rome'], ['2026-05-14T23:59', 'Europe/Rome']),
        null,
      ),
    ).toBeNull();
    expect(
      arrivalRowFor(
        leg(['2026-05-14T20:00', 'Europe/Rome'], ['2026-05-15T00:00', 'Europe/Rome']),
        null,
      )?.dayOffset,
    ).toBe(1);
  });

  describe('with the device zone set to America/Los_Angeles', () => {
    const previous = process.env['TZ'];
    beforeAll(() => {
      process.env['TZ'] = 'America/Los_Angeles';
    });
    afterAll(() => {
      if (previous === undefined) delete process.env['TZ'];
      else process.env['TZ'] = previous;
    });

    it('computes instants, date and duration from the event zones only', () => {
      const row = arrivalRowFor(
        leg(['2026-05-14T23:50', 'Europe/Istanbul'], ['2026-05-15T05:30', 'America/New_York']),
        transport,
      );
      expect(row?.date).toBe('2026-05-15');
      expect(row?.durationMinutes).toBe(760);
      expect(row?.instantMs).toBe(utc('2026-05-15T09:30:00Z'));
    });

    it('keeps a stay check-in instant in the stay zone, not the device zone', () => {
      const stay = makeStay({ check_in_time: '15:00' });
      const row = stayRowsForDay([stay], day('2026-05-12')).rows[0];
      expect(row?.instantMs).toBe(utc('2026-05-12T13:00:00Z'));
    });
  });
});

function makeStay(overrides: Partial<StayLike> = {}): StayLike {
  return {
    id: 'stay-1',
    name: 'Hotel Astoria',
    timezone: 'Europe/Budapest',
    check_in_date: '2026-05-12',
    check_in_time: null,
    check_out_date: '2026-05-16',
    check_out_time: null,
    ...overrides,
  };
}

describe('stayRowsForDay', () => {
  const stay = makeStay({ check_in_time: '15:00', check_out_time: '11:00' });
  const days = ['2026-05-12', '2026-05-13', '2026-05-14', '2026-05-15', '2026-05-16'].map(day);

  it('a 4-night stay spans 5 days: 2 rows, 3 bands, nothing stored', () => {
    expect(stayNights(stay)).toBe(4);
    const perDay = days.map((d) => stayRowsForDay([stay], d));
    expect(perDay.flatMap((p) => p.rows)).toHaveLength(2);
    expect(perDay.flatMap((p) => p.bands)).toHaveLength(3);
    expect(perDay.map((p) => p.rows.map((r) => r.kind))).toEqual([
      ['check_in'],
      [],
      [],
      [],
      ['check_out'],
    ]);
  });

  it('numbers the nights 2..4 of 4 on the in-between days', () => {
    expect(stayRowsForDay([stay], day('2026-05-13')).bands).toEqual([
      { kind: 'staying', stayId: 'stay-1', name: 'Hotel Astoria', night: 2, nights: 4 },
    ]);
    expect(stayRowsForDay([stay], day('2026-05-15')).bands[0]?.night).toBe(4);
  });

  it('check-in and check-out days show no band', () => {
    expect(stayRowsForDay([stay], day('2026-05-12')).bands).toEqual([]);
    expect(stayRowsForDay([stay], day('2026-05-16')).bands).toEqual([]);
  });

  it('computes row instants in the stay zone and leaves unknown times null', () => {
    const rowsIn = stayRowsForDay([stay], day('2026-05-12')).rows[0];
    expect(rowsIn).toMatchObject({
      kind: 'check_in',
      rowId: 'check_in:stay-1',
      time: '15:00',
      tz: 'Europe/Budapest',
      untimedAt: 'end',
    });
    expect(rowsIn?.instantMs).toBe(utc('2026-05-12T13:00:00Z'));
    const untimed = stayRowsForDay([makeStay()], day('2026-05-16')).rows[0];
    expect(untimed).toMatchObject({ kind: 'check_out', time: null, instantMs: null });
    expect(untimed?.untimedAt).toBe('start');
  });

  it('returns nothing for days outside the stay', () => {
    expect(stayRowsForDay([stay], day('2026-05-11'))).toEqual({ rows: [], bands: [] });
    expect(stayRowsForDay([stay], day('2026-05-17'))).toEqual({ rows: [], bands: [] });
  });

  it('shows a check-out and the next stay check-in on the same day, check-out first', () => {
    const next = makeStay({
      id: 'stay-2',
      name: 'Hostel B',
      check_in_date: '2026-05-16',
      check_out_date: '2026-05-18',
    });
    const rows = stayRowsForDay([next, stay], day('2026-05-16')).rows;
    expect(rows.map((r) => r.rowId)).toEqual(['check_out:stay-1', 'check_in:stay-2']);
  });

  it('shows two overlapping stays as two bands', () => {
    const other = makeStay({ id: 'stay-2', name: 'Villa', check_out_date: '2026-05-15' });
    expect(stayRowsForDay([stay, other], day('2026-05-13')).bands).toHaveLength(2);
  });

  it('ignores tombstoned stays', () => {
    const gone = makeStay({ deleted_at: '2026-05-01T00:00:00.000Z' });
    expect(stayRowsForDay([gone], day('2026-05-12'))).toEqual({ rows: [], bands: [] });
  });

  it('a one-night stay has rows on both days and no band', () => {
    const one = makeStay({ check_out_date: '2026-05-13' });
    expect(stayNights(one)).toBe(1);
    expect(stayRowsForDay([one], day('2026-05-12')).rows).toHaveLength(1);
    expect(stayRowsForDay([one], day('2026-05-13')).rows).toHaveLength(1);
  });

  it('counts nights across a month and a DST boundary by calendar date', () => {
    expect(stayNights({ check_in_date: '2026-03-28', check_out_date: '2026-04-01' })).toBe(4);
  });

  it('resolves a check-in time in a DST gap forward (Berlin 2026-03-29 02:30)', () => {
    const gap = makeStay({
      timezone: 'Europe/Berlin',
      check_in_date: '2026-03-29',
      check_in_time: '02:30',
      check_out_date: '2026-03-30',
    });
    const row = stayRowsForDay([gap], day('2026-03-29')).rows[0];
    expect(row?.instantMs).toBe(utc('2026-03-29T01:30:00Z'));
  });
});

describe('nightsWithoutStay', () => {
  it('lists runs of uncovered nights; the last trip day has no night', () => {
    const a = makeStay({ id: 'a', check_in_date: '2026-05-12', check_out_date: '2026-05-14' });
    expect(nightsWithoutStay([a], day('2026-05-12'), day('2026-05-18'))).toEqual([
      { from: '2026-05-14', to: '2026-05-17' },
    ]);
    const b = makeStay({ id: 'b', check_in_date: '2026-05-16', check_out_date: '2026-05-18' });
    expect(nightsWithoutStay([a, b], day('2026-05-12'), day('2026-05-18'))).toEqual([
      { from: '2026-05-14', to: '2026-05-15' },
    ]);
  });

  it('reports every night when there is no stay, none when fully covered, none for a 1-day trip', () => {
    expect(nightsWithoutStay([], day('2026-05-12'), day('2026-05-14'))).toEqual([
      { from: '2026-05-12', to: '2026-05-13' },
    ]);
    const full = makeStay({ check_in_date: '2026-05-12', check_out_date: '2026-05-14' });
    expect(nightsWithoutStay([full], day('2026-05-12'), day('2026-05-14'))).toEqual([]);
    expect(nightsWithoutStay([], day('2026-05-12'), day('2026-05-12'))).toEqual([]);
  });
});

describe('mergeDerivedRows', () => {
  const stored = (id: string, time: string | null) => ({
    id,
    start_local: time === null ? null : `2026-05-12T${time}`,
    start_tz: time === null ? null : 'Europe/Budapest',
    end_local: null,
    end_tz: null,
  });
  const derived = (rowId: string, instant: string | null, untimedAt: 'start' | 'end' = 'end') =>
    ({
      rowId,
      instantMs: instant === null ? null : utc(instant),
      untimedAt,
    }) satisfies DerivedPlacement;
  const ids = (merged: Array<MergedRow<{ id: string }, DerivedPlacement>>): string[] =>
    merged.map((m) => (m.kind === 'stored' ? m.item.id : m.row.rowId));

  it('places a timed derived row after the last timed item that starts at or before it', () => {
    const items = [stored('A', '09:00'), stored('U', null), stored('C', '15:00')];
    // 12:00 Budapest = 10:00Z.
    expect(ids(mergeDerivedRows(items, [derived('arr', '2026-05-12T10:00:00Z')]))).toEqual([
      'A',
      'arr',
      'U',
      'C',
    ]);
  });

  it('puts an equal-instant derived row after the item', () => {
    const items = [stored('A', '15:00')];
    expect(ids(mergeDerivedRows(items, [derived('in', '2026-05-12T13:00:00Z')]))).toEqual([
      'A',
      'in',
    ]);
  });

  it('goes before the first timed item when every timed item starts later', () => {
    const items = [stored('U', null), stored('A', '15:00')];
    expect(ids(mergeDerivedRows(items, [derived('arr', '2026-05-12T05:00:00Z')]))).toEqual([
      'U',
      'arr',
      'A',
    ]);
  });

  it('goes last when the day has no timed items', () => {
    const items = [stored('U1', null), stored('U2', null)];
    expect(ids(mergeDerivedRows(items, [derived('arr', '2026-05-12T05:00:00Z')]))).toEqual([
      'U1',
      'U2',
      'arr',
    ]);
  });

  it('puts an untimed check-out first and an untimed check-in last', () => {
    const items = [stored('A', '09:00'), stored('B', '20:00')];
    expect(
      ids(
        mergeDerivedRows(items, [
          derived('check_in:s', null, 'end'),
          derived('check_out:s', null, 'start'),
        ]),
      ),
    ).toEqual(['check_out:s', 'A', 'B', 'check_in:s']);
  });

  it('orders several derived rows in one slot by instant then rowId', () => {
    const items = [stored('A', '09:00')];
    expect(
      ids(
        mergeDerivedRows(items, [
          derived('z', '2026-05-12T12:00:00Z'),
          derived('b', '2026-05-12T11:00:00Z'),
          derived('a', '2026-05-12T11:00:00Z'),
        ]),
      ),
    ).toEqual(['A', 'a', 'b', 'z']);
  });

  it('never reorders stored items, even when they are out of chronological order', () => {
    const items = [stored('A', '10:00'), stored('B', '08:00'), stored('C', '12:00')];
    const merged = mergeDerivedRows(items, [
      derived('x', '2026-05-12T07:00:00Z'),
      derived('y', null, 'start'),
    ]);
    const storedOrder = merged.flatMap((m) => (m.kind === 'stored' ? [m.item.id] : []));
    expect(storedOrder).toEqual(['A', 'B', 'C']);
    expect(items.map((i) => i.id)).toEqual(['A', 'B', 'C']);
  });

  it('returns the stored items untouched when there is nothing derived', () => {
    const items = [stored('A', '09:00')];
    expect(ids(mergeDerivedRows(items, []))).toEqual(['A']);
    expect(mergeDerivedRows([], [])).toEqual([]);
  });

  it('merges real arrival and stay rows end to end', () => {
    const arrival = arrivalRowFor(
      leg(['2026-05-11T22:30', 'Europe/Istanbul'], ['2026-05-12T07:05', 'Europe/Budapest']),
      null,
    );
    const stay = makeStay({ check_in_time: '15:00', check_out_date: '2026-05-13' });
    const rows = [...(arrival ? [arrival] : []), ...stayRowsForDay([stay], day('2026-05-12')).rows];
    const items = [stored('lunch', '12:30')];
    expect(ids(mergeDerivedRows(items, rows))).toEqual([
      'arrival:item-1',
      'lunch',
      'check_in:stay-1',
    ]);
  });
});
