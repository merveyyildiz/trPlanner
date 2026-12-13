import { describe, expect, it } from 'vitest';
import type { IanaZone, IsoDate } from '../branded-types.js';
import {
  currencyFractionDigits,
  effectiveEnd,
  findGaps,
  findOverlaps,
  fromMinorUnits,
  isOutOfOrder,
  moveItemTimes,
  placementKeyForTimed,
  toMinorUnits,
  type TimelineItem,
} from './itinerary.js';

const zone = (tz: string): IanaZone => tz as IanaZone;
const day = (date: string): IsoDate => date as IsoDate;

function item(
  id: string,
  key: string,
  start: [string, string] | null,
  end: [string, string] | null = null,
  duration: number | null = null,
): TimelineItem {
  return {
    id,
    sort_key: key,
    start_local: start?.[0] ?? null,
    start_tz: start?.[1] ?? null,
    end_local: end?.[0] ?? null,
    end_tz: end?.[1] ?? null,
    duration_minutes: duration,
  };
}

describe('effectiveEnd', () => {
  it('returns null for an untimed item, even with a duration', () => {
    expect(effectiveEnd(item('a', 'a0', null, null, 60))).toBeNull();
  });

  it('uses start + duration when there is no end', () => {
    const it1 = item('a', 'a0', ['2026-05-10T09:30', 'Europe/Rome'], null, 90);
    // 09:30 CEST = 07:30Z, plus 90 minutes.
    expect(effectiveEnd(it1)).toBe('2026-05-10T09:00:00.000Z');
  });

  it('lets an explicit end win over the duration', () => {
    const it1 = item(
      'a',
      'a0',
      ['2026-05-10T09:00', 'Europe/Rome'],
      ['2026-05-10T10:00', 'Europe/Rome'],
      999,
    );
    expect(effectiveEnd(it1)).toBe('2026-05-10T08:00:00.000Z');
  });

  it('returns null for a start only', () => {
    expect(effectiveEnd(item('a', 'a0', ['2026-05-10T09:00', 'Europe/Rome']))).toBeNull();
  });

  it('handles a cross-zone flight as instants (Istanbul 22:30 -> Budapest 23:10)', () => {
    const flight = item(
      'f',
      'a0',
      ['2026-05-10T22:30', 'Europe/Istanbul'],
      ['2026-05-10T23:10', 'Europe/Budapest'],
    );
    // 19:30Z departure, 21:10Z arrival.
    expect(effectiveEnd(flight)).toBe('2026-05-10T21:10:00.000Z');
  });

  it('handles an overnight +1 arrival', () => {
    const flight = item(
      'f',
      'a0',
      ['2026-05-10T23:30', 'Europe/Istanbul'],
      ['2026-05-11T01:10', 'Europe/Budapest'],
    );
    expect(effectiveEnd(flight)).toBe('2026-05-10T23:10:00.000Z');
  });

  it('handles a westbound arrival that is "earlier" on the clock (London 10:00 -> New York 12:30)', () => {
    const flight = item(
      'f',
      'a0',
      ['2026-01-15T10:00', 'Europe/London'],
      ['2026-01-15T12:30', 'America/New_York'],
    );
    expect(effectiveEnd(flight)).toBe('2026-01-15T17:30:00.000Z');
  });

  it('handles 30- and 45-minute offset zones', () => {
    const kathmandu = item('k', 'a0', ['2026-05-10T09:00', 'Asia/Kathmandu'], null, 60);
    expect(effectiveEnd(kathmandu)).toBe('2026-05-10T04:15:00.000Z');
    const kolkata = item('c', 'a0', ['2026-05-10T09:00', 'Asia/Kolkata'], null, 60);
    expect(effectiveEnd(kolkata)).toBe('2026-05-10T04:30:00.000Z');
  });

  it('measures a span over the fall-back night in real time (01:00 -> 03:00 is 3 h)', () => {
    const night = item(
      'n',
      'a0',
      ['2026-10-25T01:00', 'Europe/Berlin'],
      ['2026-10-25T03:00', 'Europe/Berlin'],
    );
    // 01:00 CEST = 23:00Z (24th); 03:00 CET = 02:00Z -> 3 h.
    expect(effectiveEnd(night)).toBe('2026-10-25T02:00:00.000Z');
  });

  it('handles the date line (Auckland tomorrow vs Honolulu yesterday)', () => {
    const a = item('a', 'a0', ['2026-05-11T09:00', 'Pacific/Auckland'], null, 60);
    // 09:00 NZST = 21:00Z the day before.
    expect(effectiveEnd(a)).toBe('2026-05-10T22:00:00.000Z');
    const h = item('h', 'a0', ['2026-05-10T11:00', 'Pacific/Honolulu'], null, 60);
    expect(effectiveEnd(h)).toBe('2026-05-10T22:00:00.000Z');
  });
});

describe('moveItemTimes', () => {
  const rome = 'Europe/Rome';
  const tokyo = 'Asia/Tokyo';

  it('keeps HH:mm and replaces the date', () => {
    const moved = moveItemTimes(item('a', 'a0', ['2026-05-10T09:30', rome]), rome, {
      date: day('2026-05-14'),
      timezone: zone(rome),
    });
    expect(moved).toMatchObject({
      start_local: '2026-05-14T09:30',
      start_tz: rome,
      end_local: null,
      end_tz: null,
      dstAdjusted: false,
    });
  });

  it('shifts the end by the same day delta so a span past midnight stays intact', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-05-10T23:00', rome], ['2026-05-11T01:30', rome]),
      rome,
      { date: day('2026-05-14'), timezone: zone(rome) },
    );
    expect(moved.start_local).toBe('2026-05-14T23:00');
    expect(moved.end_local).toBe('2026-05-15T01:30');
  });

  it('moves backwards across a month boundary', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-06-02T08:00', rome], ['2026-06-02T09:00', rome]),
      rome,
      { date: day('2026-05-30'), timezone: zone(rome) },
    );
    expect(moved.start_local).toBe('2026-05-30T08:00');
    expect(moved.end_local).toBe('2026-05-30T09:00');
  });

  it('3b: adopts the target zone when the item followed the source day zone', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-05-10T09:00', rome], ['2026-05-10T10:00', rome]),
      rome,
      { date: day('2026-05-14'), timezone: zone(tokyo) },
    );
    expect(moved).toMatchObject({
      start_local: '2026-05-14T09:00',
      start_tz: tokyo,
      end_local: '2026-05-14T10:00',
      end_tz: tokyo,
    });
  });

  it('3b: keeps a deliberately different zone', () => {
    const moved = moveItemTimes(item('a', 'a0', ['2026-05-10T09:00', 'Europe/Paris']), rome, {
      date: day('2026-05-14'),
      timezone: zone(tokyo),
    });
    expect(moved.start_tz).toBe('Europe/Paris');
  });

  it('3b: converts start and end zones independently (flight)', () => {
    const moved = moveItemTimes(
      item(
        'f',
        'a0',
        ['2026-05-10T22:30', 'Europe/Istanbul'],
        ['2026-05-10T23:10', 'Europe/Budapest'],
      ),
      'Europe/Istanbul',
      { date: day('2026-05-12'), timezone: zone('Europe/Istanbul') },
    );
    expect(moved).toMatchObject({
      start_local: '2026-05-12T22:30',
      start_tz: 'Europe/Istanbul',
      end_local: '2026-05-12T23:10',
      end_tz: 'Europe/Budapest',
    });
  });

  it('3c: moving to ideas (target null) keeps every time field', () => {
    const original = item('a', 'a0', ['2026-05-10T09:30', rome], ['2026-05-10T10:30', rome]);
    const moved = moveItemTimes(original, rome, null);
    expect(moved).toMatchObject({
      start_local: '2026-05-10T09:30',
      start_tz: rome,
      end_local: '2026-05-10T10:30',
      end_tz: rome,
    });
  });

  it('3c: an idea round trip restores the time on the new date; the trip primary zone follows the day', () => {
    const idea = item('a', 'a0', ['2026-05-10T09:30', rome]);
    // From ideas the source zone is unknown: the caller passes the trip's primary timezone.
    const toDay = moveItemTimes(idea, rome, { date: day('2026-05-14'), timezone: zone(tokyo) });
    expect(toDay.start_local).toBe('2026-05-14T09:30');
    expect(toDay.start_tz).toBe(tokyo);
  });

  it('3c: an idea whose zone differs from the trip primary zone keeps it', () => {
    const idea = item('a', 'a0', ['2026-05-10T09:30', 'Europe/Paris']);
    const toDay = moveItemTimes(idea, rome, { date: day('2026-05-14'), timezone: zone(tokyo) });
    expect(toDay.start_tz).toBe('Europe/Paris');
  });

  it('keeps zones when the source zone is unknown (null)', () => {
    const moved = moveItemTimes(item('a', 'a0', ['2026-05-10T09:30', rome]), null, {
      date: day('2026-05-14'),
      timezone: zone(tokyo),
    });
    expect(moved.start_tz).toBe(rome);
  });

  it('returns an untimed item unchanged', () => {
    const moved = moveItemTimes(item('a', 'a0', null), rome, {
      date: day('2026-05-14'),
      timezone: zone(rome),
    });
    expect(moved).toEqual({
      start_local: null,
      start_tz: null,
      end_local: null,
      end_tz: null,
      dstAdjusted: false,
    });
  });

  it('resolves a DST gap forward (Berlin 02:30 on 2026-03-29 becomes 03:30)', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-03-20T02:30', 'Europe/Berlin']),
      'Europe/Berlin',
      { date: day('2026-03-29'), timezone: zone('Europe/Berlin') },
    );
    expect(moved.start_local).toBe('2026-03-29T03:30');
    expect(moved.dstAdjusted).toBe(true);
  });

  it('keeps an ambiguous fall-back time as written and means the earlier occurrence', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-10-20T02:30', 'Europe/Berlin']),
      'Europe/Berlin',
      { date: day('2026-10-25'), timezone: zone('Europe/Berlin') },
    );
    expect(moved.start_local).toBe('2026-10-25T02:30');
    expect(moved.dstAdjusted).toBe(false);
    // 02:30 CEST (earlier occurrence) = 00:30Z.
    const probe = item('p', 'a0', [moved.start_local ?? '', 'Europe/Berlin'], null, 60);
    expect(effectiveEnd(probe)).toBe('2026-10-25T01:30:00.000Z');
  });

  it('is not affected by the end date when both are on the same day across a gap', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-03-20T01:30', 'Europe/Berlin'], ['2026-03-20T02:30', 'Europe/Berlin']),
      'Europe/Berlin',
      { date: day('2026-03-29'), timezone: zone('Europe/Berlin') },
    );
    expect(moved.start_local).toBe('2026-03-29T01:30');
    expect(moved.end_local).toBe('2026-03-29T03:30');
    expect(moved.dstAdjusted).toBe(true);
  });

  it('works for midnight boundaries (23:59 and 00:00)', () => {
    const late = moveItemTimes(item('a', 'a0', ['2026-05-10T23:59', rome]), rome, {
      date: day('2026-05-11'),
      timezone: zone(rome),
    });
    expect(late.start_local).toBe('2026-05-11T23:59');
    const early = moveItemTimes(item('b', 'a0', ['2026-05-10T00:00', rome]), rome, {
      date: day('2026-05-09'),
      timezone: zone(rome),
    });
    expect(early.start_local).toBe('2026-05-09T00:00');
  });

  it('moves into Kathmandu / Auckland days without altering wall-clock time', () => {
    const moved = moveItemTimes(
      item('a', 'a0', ['2026-05-10T09:00', 'Asia/Kathmandu']),
      'Asia/Kathmandu',
      { date: day('2026-05-12'), timezone: zone('Pacific/Auckland') },
    );
    expect(moved).toMatchObject({ start_local: '2026-05-12T09:00', start_tz: 'Pacific/Auckland' });
  });
});

describe('placementKeyForTimed', () => {
  const rome = 'Europe/Rome';
  const list = [
    item('a', 'a0', ['2026-05-10T09:00', rome]),
    item('n', 'a1', null),
    item('b', 'a2', ['2026-05-10T13:00', rome]),
    item('c', 'a3', null),
  ];

  it('goes to the end when there are no timed items', () => {
    const key = placementKeyForTimed([item('n', 'a0', null)], {
      local: '2026-05-10T10:00',
      tz: rome,
    });
    expect(key > 'a0').toBe(true);
  });

  it('goes right after the last timed item that starts no later', () => {
    const key = placementKeyForTimed(list, { local: '2026-05-10T10:00', tz: rome });
    expect(key > 'a0' && key < 'a1').toBe(true);
  });

  it('goes after an item with an equal start', () => {
    const key = placementKeyForTimed(list, { local: '2026-05-10T13:00', tz: rome });
    expect(key > 'a2' && key < 'a3').toBe(true);
  });

  it('goes before the first timed item when everything starts later', () => {
    const key = placementKeyForTimed(list, { local: '2026-05-10T07:00', tz: rome });
    expect(key < 'a0').toBe(true);
  });

  it('goes after the last timed item for a late start (untimed rows keep their keys)', () => {
    const key = placementKeyForTimed(list, { local: '2026-05-10T20:00', tz: rome });
    expect(key > 'a2' && key < 'a3').toBe(true);
  });

  it('compares instants, not wall clocks, across zones', () => {
    // 12:00 in Tokyo is 03:00Z, which is before 09:00 Rome (07:00Z).
    const key = placementKeyForTimed(list, { local: '2026-05-10T12:00', tz: 'Asia/Tokyo' });
    expect(key < 'a0').toBe(true);
  });

  it('does not throw when neighbouring items share a sort_key', () => {
    const dup = [
      item('a', 'a0', ['2026-05-10T09:00', rome]),
      item('b', 'a0', ['2026-05-10T10:00', rome]),
      item('c', 'a0', ['2026-05-10T13:00', rome]),
    ];
    expect(placementKeyForTimed(dup, { local: '2026-05-10T09:30', tz: rome }) > 'a0').toBe(true);
    expect(placementKeyForTimed(dup, { local: '2026-05-10T08:00', tz: rome })).toBeTruthy();
  });
});

describe('findGaps', () => {
  const tz = 'Europe/Rome';
  it('reports a gap of at least 30 minutes between adjacent timed items', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', tz], ['2026-05-10T10:00', tz]),
      item('b', 'a1', ['2026-05-10T11:15', tz]),
    ];
    expect(findGaps(items)).toEqual([{ beforeId: 'a', afterId: 'b', minutes: 75 }]);
  });

  it('ignores gaps under the threshold and respects a custom threshold', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', tz], ['2026-05-10T10:00', tz]),
      item('b', 'a1', ['2026-05-10T10:20', tz]),
    ];
    expect(findGaps(items)).toEqual([]);
    expect(findGaps(items, 15)).toHaveLength(1);
  });

  it('derives the previous end from start + duration', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', tz], null, 60),
      item('b', 'a1', ['2026-05-10T12:00', tz]),
    ];
    expect(findGaps(items)[0]?.minutes).toBe(120);
  });

  it('reports nothing across an untimed row, or after an item with no known end', () => {
    expect(
      findGaps([
        item('a', 'a0', ['2026-05-10T09:00', tz], ['2026-05-10T10:00', tz]),
        item('n', 'a1', null),
        item('b', 'a2', ['2026-05-10T14:00', tz]),
      ]),
    ).toEqual([]);
    expect(
      findGaps([
        item('a', 'a0', ['2026-05-10T09:00', tz]),
        item('b', 'a1', ['2026-05-10T14:00', tz]),
      ]),
    ).toEqual([]);
  });

  it('measures a cross-zone gap in real time', () => {
    const items = [
      item(
        'f',
        'a0',
        ['2026-05-10T22:30', 'Europe/Istanbul'],
        ['2026-05-10T23:10', 'Europe/Budapest'],
      ),
      item('h', 'a1', ['2026-05-11T00:10', 'Europe/Budapest']),
    ];
    expect(findGaps(items)[0]?.minutes).toBe(60);
  });
});

describe('findOverlaps', () => {
  const tz = 'Europe/Rome';
  it('finds intersecting intervals, using duration when there is no end', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', tz], ['2026-05-10T11:00', tz]),
      item('b', 'a1', ['2026-05-10T10:30', tz], null, 60),
      item('c', 'a2', ['2026-05-10T12:00', tz], null, 30),
    ];
    expect(findOverlaps(items)).toEqual([{ aId: 'a', bId: 'b' }]);
  });

  it('treats touching intervals as not overlapping', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', tz], ['2026-05-10T10:00', tz]),
      item('b', 'a1', ['2026-05-10T10:00', tz], ['2026-05-10T11:00', tz]),
    ];
    expect(findOverlaps(items)).toEqual([]);
  });

  it('skips items without a known end or without a start', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', tz]),
      item('b', 'a1', ['2026-05-10T09:30', tz], ['2026-05-10T10:00', tz]),
      item('c', 'a2', null, null, 90),
    ];
    expect(findOverlaps(items)).toEqual([]);
  });

  it('compares instants across zones', () => {
    const items = [
      item('a', 'a0', ['2026-05-10T09:00', 'Europe/Rome'], null, 60),
      // 16:30 Tokyo = 07:30Z = 09:30 Rome: overlaps.
      item('b', 'a1', ['2026-05-10T16:30', 'Asia/Tokyo'], null, 30),
    ];
    expect(findOverlaps(items)).toEqual([{ aId: 'a', bId: 'b' }]);
  });
});

describe('isOutOfOrder', () => {
  const tz = 'Europe/Rome';
  const a = item('a', 'a0', ['2026-05-10T09:00', tz]);
  const n = item('n', 'a1', null);
  const b = item('b', 'a2', ['2026-05-10T08:00', tz]);
  const c = item('c', 'a3', ['2026-05-10T11:00', tz]);

  it('flags a start earlier than the previous timed row, skipping untimed rows', () => {
    expect(isOutOfOrder([a, n, b, c], 'b')).toBe(true);
  });

  it('flags a start later than the next timed row', () => {
    expect(isOutOfOrder([a, n, b, c], 'a')).toBe(true);
  });

  it('does not flag a consistent item, an untimed item or an unknown id', () => {
    expect(isOutOfOrder([a, n, b, c], 'c')).toBe(false);
    expect(isOutOfOrder([a, n, b, c], 'n')).toBe(false);
    expect(isOutOfOrder([a, n, b, c], 'zzz')).toBe(false);
  });

  it('compares as instants, not clock strings', () => {
    // 10:00 Tokyo (01:00Z) is earlier than 09:00 Rome (07:00Z) although "10:00" > "09:00".
    const rome = item('r', 'a0', ['2026-05-10T09:00', 'Europe/Rome']);
    const tokyo = item('t', 'a1', ['2026-05-10T10:00', 'Asia/Tokyo']);
    expect(isOutOfOrder([rome, tokyo], 't')).toBe(true);
    expect(isOutOfOrder([tokyo, rome], 't')).toBe(false);
  });

  it('treats equal starts as in order', () => {
    const x = item('x', 'a0', ['2026-05-10T09:00', tz]);
    const y = item('y', 'a1', ['2026-05-10T09:00', tz]);
    expect(isOutOfOrder([x, y], 'y')).toBe(false);
  });
});

describe('money minor units', () => {
  it('has a static fraction-digit table', () => {
    expect(currencyFractionDigits('USD')).toBe(2);
    expect(currencyFractionDigits('TRY')).toBe(2);
    expect(currencyFractionDigits('JPY')).toBe(0);
    expect(currencyFractionDigits('KWD')).toBe(3);
    expect(currencyFractionDigits('eur')).toBe(2);
  });

  it('converts typed amounts to minor units without float error', () => {
    expect(toMinorUnits('12.50', 'USD')).toBe(1250);
    expect(toMinorUnits('12,5', 'TRY')).toBe(1250);
    expect(toMinorUnits('12', 'EUR')).toBe(1200);
    expect(toMinorUnits('0.1', 'EUR')).toBe(10);
    expect(toMinorUnits('19.99', 'EUR')).toBe(1999);
    expect(toMinorUnits(1.005, 'EUR')).toBe(101);
    expect(toMinorUnits('500', 'JPY')).toBe(500);
    expect(toMinorUnits('1.234', 'KWD')).toBe(1234);
  });

  it('rounds half up only for the number overload; typed text never rounds (Phase 9a)', () => {
    expect(toMinorUnits(1.004, 'USD')).toBe(100);
    expect(toMinorUnits(99.5, 'JPY')).toBe(100);
    expect(toMinorUnits('1.0049', 'USD')).toBeNull();
    expect(toMinorUnits('99.5', 'JPY')).toBeNull();
  });

  it('rejects negatives, garbage and unsafe magnitudes', () => {
    expect(toMinorUnits('-1', 'USD')).toBeNull();
    expect(toMinorUnits('abc', 'USD')).toBeNull();
    expect(toMinorUnits('', 'USD')).toBeNull();
    expect(toMinorUnits('1e3', 'USD')).toBeNull();
    expect(toMinorUnits('99999999999999999999', 'USD')).toBeNull();
  });

  it('formats minor units back to a plain decimal', () => {
    expect(fromMinorUnits(1250, 'USD')).toBe('12.50');
    expect(fromMinorUnits(5, 'USD')).toBe('0.05');
    expect(fromMinorUnits(0, 'USD')).toBe('0.00');
    expect(fromMinorUnits(500, 'JPY')).toBe('500');
    expect(fromMinorUnits(1234, 'KWD')).toBe('1.234');
  });

  it('round-trips', () => {
    for (const [amount, currency] of [
      ['0.99', 'USD'],
      ['1234.56', 'TRY'],
      ['7', 'JPY'],
      ['0.001', 'KWD'],
    ] as const) {
      const minor = toMinorUnits(amount, currency);
      expect(minor).not.toBeNull();
      expect(toMinorUnits(fromMinorUnits(minor ?? 0, currency), currency)).toBe(minor);
    }
  });
});
