import { afterEach, describe, expect, it } from 'vitest';
import type { IanaZone, IsoDate } from '../branded-types.js';
import {
  nextUpcoming,
  relativeDay,
  type UpcomingItem,
  type UpcomingStay,
} from './next-upcoming.js';

const zone = (z: string) => z as IanaZone;
const date = (d: string) => d as IsoDate;

function item(id: string, over: Partial<UpcomingItem> = {}): UpcomingItem {
  return {
    id,
    kind: 'activity',
    title: id,
    start_local: null,
    start_tz: null,
    end_local: null,
    end_tz: null,
    ...over,
  };
}

function stay(over: Partial<UpcomingStay> = {}): UpcomingStay {
  return {
    id: 's1',
    name: 'Hotel Astoria',
    timezone: 'Europe/Budapest',
    check_in_date: '2026-05-12',
    check_in_time: null,
    check_out_date: '2026-05-16',
    check_out_time: null,
    ...over,
  };
}

const at = (iso: string) => new Date(iso);

describe('nextUpcoming', () => {
  it('orders candidates by instant across zones, not by wall clock', () => {
    // 10:00 Istanbul (07:00Z) is before 09:00 Budapest in May? Budapest 09:00 = 07:00Z too: use 09:30.
    const result = nextUpcoming({
      now: at('2026-05-12T00:00:00Z'),
      stays: [],
      items: [
        item('bud', { start_local: '2026-05-12T09:30', start_tz: 'Europe/Budapest' }), // 07:30Z
        item('ist', { start_local: '2026-05-12T10:00', start_tz: 'Europe/Istanbul' }), // 07:00Z
        item('la', { start_local: '2026-05-12T00:30', start_tz: 'America/Los_Angeles' }), // 07:30Z
      ],
    });
    expect(result.upcoming.map((e) => e.id)).toEqual(['ist', 'bud', 'la']);
  });

  it('never returns untimed items or untimed stay events', () => {
    const result = nextUpcoming({
      now: at('2026-05-01T00:00:00Z'),
      items: [item('untimed')],
      stays: [stay()],
    });
    expect(result).toEqual({ inProgress: [], upcoming: [] });
  });

  it('includes timed stay check-in and check-out in the stay zone', () => {
    const result = nextUpcoming({
      now: at('2026-05-01T00:00:00Z'),
      items: [],
      stays: [stay({ check_in_time: '14:00', check_out_time: '11:00' })],
    });
    expect(result.upcoming.map((e) => [e.source, e.local, e.tz])).toEqual([
      ['stay_check_in', '2026-05-12T14:00', 'Europe/Budapest'],
      ['stay_check_out', '2026-05-16T11:00', 'Europe/Budapest'],
    ]);
    expect(result.upcoming[0]?.instant).toBe('2026-05-12T12:00:00.000Z');
  });

  it('skips tombstoned items and stays', () => {
    const result = nextUpcoming({
      now: at('2026-05-01T00:00:00Z'),
      items: [
        item('gone', {
          start_local: '2026-05-12T10:00',
          start_tz: 'Europe/Budapest',
          deleted_at: '2026-05-02T00:00:00Z',
        }),
      ],
      stays: [stay({ check_in_time: '14:00', deleted_at: '2026-05-02T00:00:00Z' })],
    });
    expect(result.upcoming).toEqual([]);
  });

  it('limits to 3 by default and honours a custom limit', () => {
    const items = [1, 2, 3, 4, 5].map((n) =>
      item(`i${n}`, { start_local: `2026-05-1${n}T10:00`, start_tz: 'Europe/Budapest' }),
    );
    const now = at('2026-05-01T00:00:00Z');
    expect(nextUpcoming({ now, items, stays: [] }).upcoming).toHaveLength(3);
    expect(nextUpcoming({ now, items, stays: [] }, 5).upcoming).toHaveLength(5);
  });

  it('treats an event exactly at now as started (not upcoming)', () => {
    const result = nextUpcoming({
      now: at('2026-05-12T08:00:00Z'),
      stays: [],
      items: [item('x', { start_local: '2026-05-12T10:00', start_tz: 'Europe/Budapest' })],
    });
    expect(result.upcoming).toEqual([]);
  });

  describe('in-progress transport', () => {
    const flight = item('tk', {
      kind: 'transport',
      title: 'TK1035',
      start_local: '2026-05-14T22:30',
      start_tz: 'Europe/Istanbul', // 19:30Z
      end_local: '2026-05-15T00:10',
      end_tz: 'Europe/Budapest', // 22:10Z on 14th
    });

    it('lists a flight with depart <= now < arrive first, then upcoming', () => {
      const result = nextUpcoming({
        now: at('2026-05-14T20:00:00Z'),
        stays: [],
        items: [
          item('dinner', { start_local: '2026-05-15T20:00', start_tz: 'Europe/Budapest' }),
          flight,
        ],
      });
      expect(result.inProgress).toHaveLength(1);
      expect(result.inProgress[0]).toMatchObject({
        itemId: 'tk',
        arrivalLocal: '2026-05-15T00:10',
        arrivalTz: 'Europe/Budapest',
        minutesRemaining: 130,
      });
      expect(result.upcoming.map((e) => e.id)).toEqual(['dinner']);
    });

    it('is upcoming before departure and gone after arrival', () => {
      const before = nextUpcoming({ now: at('2026-05-14T19:29:00Z'), stays: [], items: [flight] });
      expect(before.inProgress).toEqual([]);
      expect(before.upcoming.map((e) => e.id)).toEqual(['tk']);
      const after = nextUpcoming({ now: at('2026-05-14T22:10:00Z'), stays: [], items: [flight] });
      expect(after).toEqual({ inProgress: [], upcoming: [] });
    });

    it('does not offer the arrival as a separate candidate', () => {
      const result = nextUpcoming({ now: at('2026-05-14T20:00:00Z'), stays: [], items: [flight] });
      expect(result.upcoming).toEqual([]);
    });

    it('handles a westbound flight that arrives "before" it departs on the wall clock', () => {
      const westbound = item('ba', {
        kind: 'transport',
        start_local: '2026-05-14T10:00',
        start_tz: 'Europe/London', // 09:00Z
        end_local: '2026-05-14T12:30',
        end_tz: 'America/New_York', // 16:30Z
      });
      const mid = nextUpcoming({ now: at('2026-05-14T12:00:00Z'), stays: [], items: [westbound] });
      expect(mid.inProgress[0]?.minutesRemaining).toBe(270);
      const done = nextUpcoming({ now: at('2026-05-14T16:30:00Z'), stays: [], items: [westbound] });
      expect(done.inProgress).toEqual([]);
    });

    it('handles a date-line crossing: Auckland departure, Honolulu arrival the previous calendar day', () => {
      const leg = item('nz', {
        kind: 'transport',
        start_local: '2026-05-15T08:00',
        start_tz: 'Pacific/Auckland', // UTC+12 -> 20:00Z on 14th
        end_local: '2026-05-14T20:00',
        end_tz: 'Pacific/Honolulu', // UTC-10 -> 06:00Z on 15th
      });
      const result = nextUpcoming({ now: at('2026-05-15T00:00:00Z'), stays: [], items: [leg] });
      expect(result.inProgress[0]).toMatchObject({ itemId: 'nz', minutesRemaining: 360 });
    });

    it('a transport without an end is an ordinary timed candidate', () => {
      const result = nextUpcoming({
        now: at('2026-05-01T00:00:00Z'),
        stays: [],
        items: [
          item('bus', {
            kind: 'transport',
            start_local: '2026-05-02T08:00',
            start_tz: 'Europe/Berlin',
          }),
        ],
      });
      expect(result.upcoming.map((e) => e.id)).toEqual(['bus']);
    });
  });

  describe('DST', () => {
    it('resolves a time in the spring-forward gap forward (02:30 -> 03:30 CEST)', () => {
      const result = nextUpcoming({
        now: at('2026-03-29T00:00:00Z'),
        stays: [],
        items: [item('gap', { start_local: '2026-03-29T02:30', start_tz: 'Europe/Berlin' })],
      });
      expect(result.upcoming[0]?.instant).toBe('2026-03-29T01:30:00.000Z');
      expect(result.upcoming[0]?.local).toBe('2026-03-29T03:30');
    });

    it('resolves an overlap time to the earlier occurrence (02:30 CEST)', () => {
      const result = nextUpcoming({
        now: at('2026-10-24T00:00:00Z'),
        stays: [],
        items: [item('overlap', { start_local: '2026-10-25T02:30', start_tz: 'Europe/Berlin' })],
      });
      expect(result.upcoming[0]?.instant).toBe('2026-10-25T00:30:00.000Z');
    });

    it('computes minutesUntil on instants across the fall-back night', () => {
      const result = nextUpcoming({
        now: at('2026-10-25T00:00:00Z'), // 02:00 CEST
        stays: [],
        items: [item('after', { start_local: '2026-10-25T04:00', start_tz: 'Europe/Berlin' })], // 03:00Z
      });
      expect(result.upcoming[0]?.minutesUntil).toBe(180);
    });
  });

  describe('device timezone independence', () => {
    const original = process.env.TZ;
    afterEach(() => {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    });

    it.each(['America/Los_Angeles', 'Pacific/Auckland', 'Asia/Kolkata'])(
      'gives the same answer with the device in %s',
      (deviceTz) => {
        process.env.TZ = deviceTz;
        const result = nextUpcoming({
          now: at('2026-05-12T00:00:00Z'),
          stays: [stay({ check_in_time: '14:00' })],
          items: [
            item('breakfast', { start_local: '2026-05-12T08:30', start_tz: 'Europe/Budapest' }),
          ],
        });
        expect(result.upcoming.map((e) => [e.id, e.instant, e.local])).toEqual([
          ['breakfast', '2026-05-12T06:30:00.000Z', '2026-05-12T08:30'],
          ['s1', '2026-05-12T12:00:00.000Z', '2026-05-12T14:00'],
        ]);
      },
    );
  });
});

describe('relativeDay', () => {
  it('is judged in the event zone, not the device zone', () => {
    // 2026-05-12 22:00Z is already 05-13 in Tokyo and still 05-12 in Los Angeles.
    const now = at('2026-05-12T22:00:00Z');
    expect(relativeDay(date('2026-05-13'), zone('Asia/Tokyo'), now)).toEqual({ kind: 'today' });
    expect(relativeDay(date('2026-05-13'), zone('America/Los_Angeles'), now)).toEqual({
      kind: 'tomorrow',
    });
  });

  it('reports other days with the offset, including past days', () => {
    const now = at('2026-05-12T10:00:00Z');
    expect(relativeDay(date('2026-05-16'), zone('Europe/Budapest'), now)).toEqual({
      kind: 'other',
      daysFromToday: 4,
    });
    expect(relativeDay(date('2026-05-10'), zone('Europe/Budapest'), now)).toEqual({
      kind: 'other',
      daysFromToday: -2,
    });
  });
});
