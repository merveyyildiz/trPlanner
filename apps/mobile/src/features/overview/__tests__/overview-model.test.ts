import { makeDay, makeItem } from '@/test-utils/itinerary-fixtures';
import type { Stay } from '@/features/stays/types';
import type { TransportDetail } from '@/features/transport/types';
import type { Destination, Trip } from '@/features/trips/trip-types';

import {
  COLLAPSED_DAYS,
  COLLAPSE_AFTER_DAYS,
  dayRows,
  headerModel,
  nextSection,
  nightGaps,
  shortRange,
  stayRows,
  todayShortcut,
  transportRows,
  visibleDayRows,
} from '../overview-model';

const BUDAPEST = 'Europe/Budapest';
const ISTANBUL = 'Europe/Istanbul';

const trip: Trip = {
  id: 'trip-1',
  name: 'Orta Avrupa',
  start_date: '2026-05-12',
  end_date: '2026-05-18',
  primary_timezone: BUDAPEST,
  cover_url: null,
  version: 1,
  server_seq: 1,
  created_at: '',
  updated_at: '',
  deleted_at: null,
};

const days = Array.from({ length: 7 }, (_, index) => ({
  ...makeDay(`d${index + 1}`, `2026-05-${String(12 + index).padStart(2, '0')}`),
  timezone: BUDAPEST,
}));

function dest(id: string, name: string): Destination {
  return {
    id,
    trip_id: 'trip-1',
    name,
    country_code: null,
    timezone: BUDAPEST,
    lat: null,
    lng: null,
    sort_key: id,
    version: 1,
    server_seq: 1,
    created_at: '',
    updated_at: '',
    deleted_at: null,
  };
}

function stay(extra: Partial<Stay> & { id: string }): Stay {
  return {
    trip_id: 'trip-1',
    name: 'Hotel Astoria',
    address: null,
    check_in_date: '2026-05-12',
    check_in_time: null,
    check_out_date: '2026-05-16',
    check_out_time: null,
    timezone: BUDAPEST,
    cost_minor: null,
    cost_currency: null,
    booking_ref: null,
    booking_url: null,
    version: 1,
    server_seq: 1,
    created_at: '',
    updated_at: '',
    deleted_at: null,
    ...extra,
  } as Stay;
}

const meal = (id: string, local: string, extra = {}) =>
  makeItem({
    id,
    day_id: 'd3',
    kind: 'meal',
    title: 'Café Central',
    start_local: local,
    start_tz: BUDAPEST,
    ...extra,
  });

const flight = makeItem({
  id: 'tk',
  day_id: 'd3',
  kind: 'transport',
  title: 'TK1035 İstanbul → Budapeşte',
  start_local: '2026-05-14T22:30',
  start_tz: ISTANBUL,
  end_local: '2026-05-15T07:05',
  end_tz: BUDAPEST,
});

// 2026-05-14 12:00 in Budapest (10:00Z).
const NOON = new Date('2026-05-14T10:00:00Z');
// A device in Istanbul (UTC+3): never the trip zone.
const ISTANBUL_DEVICE = () => 180;

describe('headerModel', () => {
  it('summarises range, day count, status and destination order', () => {
    const header = headerModel(trip, days, [dest('a', 'İstanbul'), dest('b', 'Budapeşte')], NOON);
    expect(header.dayCountLabel).toBe('7 gün');
    expect(header.status).toBe('ongoing');
    expect(header.destinationLine).toBe('İstanbul → Budapeşte');
    expect(header.dateRange).toContain('Mayıs'.slice(0, 3));
  });

  it('has no destination line without destinations', () => {
    expect(headerModel(trip, days, [], NOON).destinationLine).toBeNull();
  });
});

describe('todayShortcut', () => {
  it('points at today while ongoing, judged in the trip zone', () => {
    expect(todayShortcut(trip, days, NOON)).toEqual({
      dayId: 'd3',
      dayNumber: 3,
      label: 'Bugün · Gün 3',
    });
  });

  it('uses the trip zone, not the device zone, at a day boundary', () => {
    // 23:30 on 14 May in Budapest is already 00:30 on 15 May in Istanbul.
    const late = new Date('2026-05-14T21:30:00Z');
    expect(todayShortcut(trip, days, late)?.dayNumber).toBe(3);
  });

  it('is hidden before and after the trip', () => {
    expect(todayShortcut(trip, days, new Date('2026-05-01T10:00:00Z'))).toBeNull();
    expect(todayShortcut(trip, days, new Date('2026-06-01T10:00:00Z'))).toBeNull();
  });
});

describe('nextSection', () => {
  const base = { trip, days, stays: [] as Stay[], now: NOON, deviceOffsetAt: ISTANBUL_DEVICE };

  it('lists the next 3 timed events by instant, ignoring untimed ones and ideas', () => {
    const model = nextSection({
      ...base,
      items: [
        meal('late', '2026-05-14T20:00'),
        meal('soon', '2026-05-14T13:30'),
        meal('untimed', '', { start_local: null, start_tz: null }),
        meal('idea', '2026-05-14T15:00', { day_id: null }),
        meal('tomorrow', '2026-05-15T09:00', { day_id: 'd4' }),
        meal('later', '2026-05-16T09:00', { day_id: 'd5' }),
      ],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.rows.map((row) => row.key)).toEqual(['item:soon', 'item:late', 'item:tomorrow']);
    expect(model.empty).toBe(false);
  });

  it('labels the day in the event zone and adds "sonra" under 24 hours', () => {
    const model = nextSection({
      ...base,
      items: [meal('soon', '2026-05-14T13:30'), meal('tomorrow', '2026-05-15T09:00')],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    const [soon, tomorrow] = model.rows;
    expect(soon?.dayLabel).toBe('Bugün');
    expect(soon?.time).toBe('13:30');
    expect(soon?.untilLabel).toBe('1 sa 30 dk sonra');
    expect(tomorrow?.dayLabel).toBe('Yarın');
    // 21 h away: still under 24 h.
    expect(tomorrow?.untilLabel).toBe('21 sa sonra');
  });

  it('shows no countdown from 24 hours away and a weekday date label', () => {
    const model = nextSection({
      ...base,
      items: [meal('far', '2026-05-16T09:00', { day_id: 'd5' })],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.rows[0]?.untilLabel).toBeNull();
    expect(model.rows[0]?.dayLabel).toBe('16 May Cmt');
  });

  it('adds a zone label only when the event clock differs from the device clock', () => {
    const model = nextSection({
      ...base,
      items: [meal('here', '2026-05-14T13:30')],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    // Budapest is UTC+2 in May, the device UTC+3.
    expect(model.rows[0]?.zoneLabel).toBe('Budapeşte');

    const same = nextSection({
      ...base,
      deviceOffsetAt: () => 120,
      items: [meal('x', '2026-05-14T13:30')],
    });
    if (same.kind !== 'list') throw new Error('expected list');
    expect(same.rows[0]?.zoneLabel).toBeNull();
  });

  it('reports a transport in progress with its arrival in the arrival zone', () => {
    // 2026-05-15 01:00 Budapest = 23:00Z on the 14th: after departure 22:30 IST (19:30Z).
    const model = nextSection({
      ...base,
      now: new Date('2026-05-14T23:00:00Z'),
      items: [flight, meal('breakfast', '2026-05-15T08:00', { day_id: 'd4' })],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.inProgress).toHaveLength(1);
    expect(model.inProgress[0]?.label).toBe(
      'Yoldasın · TK1035 İstanbul → Budapeşte · varış 07:05 Budapeşte saati',
    );
    expect(model.rows.map((row) => row.key)).toEqual(['item:breakfast']);
  });

  it('uses stay check-in and check-out as events, not their generated item rows', () => {
    const model = nextSection({
      ...base,
      stays: [
        stay({
          id: 's1',
          check_in_date: '2026-05-12',
          check_out_date: '2026-05-15',
          check_out_time: '11:00',
        }),
      ],
      items: [
        makeItem({
          id: 'out-row',
          day_id: 'd4',
          kind: 'stay_event',
          title: 'Hotel Astoria',
          start_local: '2026-05-15T11:00',
          start_tz: BUDAPEST,
        }),
      ],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.rows.map((row) => row.key)).toEqual(['stay_check_out:s1']);
    expect(model.rows[0]?.title).toBe('Çıkış: Hotel Astoria');
    expect(model.rows[0]?.dayId).toBe('d4');
  });

  it('says how long until the trip starts, and nothing is empty-timed', () => {
    const model = nextSection({ ...base, now: new Date('2026-05-02T10:00:00Z'), items: [] });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.startsIn).toBe('10 gün sonra başlıyor');
    expect(model.empty).toBe(true);
  });

  it('finishes after the trip', () => {
    const model = nextSection({ ...base, now: new Date('2026-06-01T10:00:00Z'), items: [] });
    expect(model).toEqual({ kind: 'finished', label: 'Seyahat tamamlandı.' });
  });

  it('still shows an overnight return flight in the air after the last day has ended', () => {
    const returnFlight = makeItem({
      id: 'ret',
      day_id: 'd7',
      kind: 'transport',
      title: 'TK1036 Budapeşte → İstanbul',
      start_local: '2026-05-18T22:30',
      start_tz: BUDAPEST,
      end_local: '2026-05-19T02:10',
      end_tz: ISTANBUL,
    });
    // 00:30 on 19 May in Budapest: the trip is past, the flight lands at 02:10 Istanbul (23:10Z).
    const model = nextSection({
      ...base,
      now: new Date('2026-05-18T22:30:00Z'),
      items: [returnFlight],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.inProgress.map((row) => row.itemId)).toEqual(['ret']);
  });

  it('exposes the booking reference for the copy button', () => {
    const model = nextSection({
      ...base,
      items: [meal('r', '2026-05-14T13:30', { booking_ref: 'ABC123' })],
    });
    if (model.kind !== 'list') throw new Error('expected list');
    expect(model.rows[0]?.bookingRef).toBe('ABC123');
  });
});

describe('stays', () => {
  it('orders rows by check-in and formats dates and nights', () => {
    const rows = stayRows(
      [
        stay({ id: 'b', name: 'B', check_in_date: '2026-05-16', check_out_date: '2026-05-18' }),
        stay({ id: 'a', name: 'A', booking_ref: 'XY1' }),
      ],
      days,
    );
    expect(rows.map((row) => row.id)).toEqual(['a', 'b']);
    expect(rows[0]?.dates).toBe('12–16 May · 4 gece');
    expect(rows[0]?.bookingRef).toBe('XY1');
    expect(rows[0]?.checkInDayId).toBe('d1');
  });

  it('writes a range across months in full', () => {
    expect(shortRange('2026-04-30', '2026-05-02')).toBe('30 Nis – 2 May');
  });

  it('describes night gaps without suggesting anything', () => {
    const gaps = nightGaps(
      [stay({ id: 'a', check_out_date: '2026-05-16' })],
      '2026-05-12',
      '2026-05-18',
    );
    // Nights of the 16th and 17th are uncovered.
    expect(gaps).toEqual([{ from: '2026-05-16', label: '16–18 May arası konaklama yok' }]);
  });

  it('words a single uncovered night as that night', () => {
    const gaps = nightGaps(
      [
        stay({ id: 'a', check_out_date: '2026-05-16' }),
        stay({ id: 'b', check_in_date: '2026-05-17', check_out_date: '2026-05-18' }),
      ],
      '2026-05-12',
      '2026-05-18',
    );
    expect(gaps).toEqual([{ from: '2026-05-16', label: '16–17 May gecesi için konaklama yok' }]);
  });

  it('has no gaps for an undated trip', () => {
    expect(nightGaps([], null, null)).toEqual([]);
  });
});

describe('transportRows', () => {
  const detail: TransportDetail = {
    id: 'tk',
    trip_id: 'trip-1',
    mode: 'flight',
    carrier: null,
    number: null,
    from_name: null,
    to_name: null,
    from_code: 'IST',
    to_code: 'BUD',
    terminal: null,
    gate: null,
    platform: null,
    coach: null,
    seat: null,
    travel_class: null,
    version: 1,
    server_seq: 1,
    created_at: '',
    updated_at: '',
    deleted_at: null,
  } as TransportDetail;

  it('orders legs by departure instant across zones and shows both times', () => {
    const earlierInstant = makeItem({
      id: 'train',
      day_id: 'd3',
      kind: 'transport',
      title: 'Tren',
      // 23:00 Budapest = 21:00Z, later than the 22:30 Istanbul flight (19:30Z).
      start_local: '2026-05-14T23:00',
      start_tz: BUDAPEST,
    });
    const rows = transportRows([earlierInstant, flight, meal('m', '2026-05-14T09:00')], {
      tk: detail,
    });
    expect(rows.map((row) => row.itemId)).toEqual(['tk', 'train']);
    expect(rows[0]?.route).toBe('IST → BUD');
    expect(rows[0]?.when).toBe('14 May Per 22:30 → 07:05 +1');
  });

  it('puts a leg without a time last', () => {
    const untimed = makeItem({ id: 'u', kind: 'transport', title: 'Tren' });
    const rows = transportRows([untimed, flight], {});
    expect(rows.map((row) => row.itemId)).toEqual(['tk', 'u']);
    expect(rows[1]?.when).toBe('Saat belli değil');
  });
});

describe('dayRows', () => {
  it('summarises count, first time, icons and today per day', () => {
    const rows = dayRows(
      days,
      [{ ...dest('x', 'Budapeşte') }],
      [
        meal('m1', '2026-05-14T13:00'),
        meal('m2', '2026-05-14T09:30'),
        flight,
        makeItem({ id: 'u', day_id: 'd3' }),
        makeItem({ id: 'in', day_id: 'd1', kind: 'stay_event' }),
      ],
      NOON,
    );
    const third = rows[2];
    expect(third?.title).toBe('Gün 3 · 14 May Per');
    // 09:30 Budapest (07:30Z) is earlier than the 22:30 Istanbul flight (19:30Z).
    expect(third?.summary).toBe("4 öğe · 09:30'da başlıyor");
    expect(third?.hasTransport).toBe(true);
    expect(third?.isToday).toBe(true);
    expect(rows[0]?.hasStayEvent).toBe(true);
    expect(rows[1]?.summary).toBe('Henüz plan yok');
    expect(rows[1]?.isToday).toBe(false);
  });

  it('adds the day city when the day has a destination', () => {
    const withCity = days.slice(0, 1).map((day) => ({ ...day, destination_id: 'x' }));
    const rows = dayRows(withCity, [dest('x', 'Budapeşte')], [], NOON);
    expect(rows[0]?.title).toBe('Gün 1 · 12 May Sal · Budapeşte');
  });
});

describe('visibleDayRows', () => {
  const many = Array.from({ length: 21 }, (_, index) => index);

  it('collapses long trips to the first week until expanded', () => {
    expect(visibleDayRows(many, false)).toHaveLength(COLLAPSED_DAYS);
    expect(visibleDayRows(many, true)).toHaveLength(21);
  });

  it('never collapses a trip of 14 days or fewer', () => {
    expect(visibleDayRows(many.slice(0, COLLAPSE_AFTER_DAYS), false)).toHaveLength(14);
  });
});
