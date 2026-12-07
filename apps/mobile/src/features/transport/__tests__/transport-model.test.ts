import { arrivalRowFor } from '@trplanner/shared';

import { makeItem } from '@/test-utils/itinerary-fixtures';

import {
  arrivalAccessibilityLabel,
  arrivalRouteTitle,
  buildTransportRowModel,
  cityClockLabel,
  deviceTimeNote,
  offsetBadge,
  offsetSpoken,
  spellOut,
  zoneCityName,
} from '../transport-model';
import type { TransportDetail } from '../types';

const detail = (extra: Partial<TransportDetail> = {}): TransportDetail => ({
  id: 't',
  trip_id: 'trip-1',
  mode: 'flight',
  carrier: 'Turkish Airlines',
  number: 'TK1035',
  from_name: 'İstanbul Havalimanı',
  to_name: 'Budapeşte Ferenc Liszt',
  from_code: 'IST',
  to_code: 'BUD',
  terminal: null,
  gate: null,
  platform: null,
  coach: null,
  seat: '14C',
  travel_class: null,
  version: 1,
  server_seq: 1,
  created_at: '',
  updated_at: '',
  deleted_at: null,
  ...extra,
});

const flight = makeItem({
  id: 't',
  kind: 'transport',
  title: 'Uçak · IST → BUD',
  start_local: '2026-05-01T22:30',
  start_tz: 'Europe/Istanbul',
  end_local: '2026-05-02T00:40',
  end_tz: 'Europe/Budapest',
  booking_ref: 'ABC123',
});

describe('buildTransportRowModel', () => {
  it('shows each time in its own zone with +1 and the real duration', () => {
    const model = buildTransportRowModel(flight, detail(), 'Europe/Budapest');
    expect(model.route).toBe('IST → BUD');
    expect(model.secondary).toBe('İstanbul Havalimanı → Budapeşte Ferenc Liszt');
    expect(model.departTime).toBe('22:30');
    expect(model.arriveTime).toBe('00:40');
    expect(model.arriveBadge).toBe('+1');
    // The departure zone differs from the day's zone and is labelled; the arrival zone is the day's.
    expect(model.departZone).toBe('İstanbul');
    expect(model.arriveZone).toBeNull();
    expect(model.durationLabel).toBe('3 sa 10 dk');
    expect(model.carrierLine).toBe('Turkish Airlines TK1035');
    expect(model.seat).toBe('14C');
    expect(model.bookingRef).toBe('ABC123');
  });

  it('falls back from codes to names to cities to the title', () => {
    expect(buildTransportRowModel(flight, detail({ from_code: null }), 'x').route).toBe(
      'İstanbul Havalimanı → Budapeşte Ferenc Liszt',
    );
    expect(
      buildTransportRowModel(flight, detail({ from_code: null, from_name: null }), 'x').route,
    ).toBe('İstanbul → Budapeşte');
    expect(
      buildTransportRowModel(makeItem({ id: 'u', kind: 'transport', title: 'Tren' }), null, 'x')
        .route,
    ).toBe('Tren');
  });

  it('marks a westbound arrival that reads earlier than the departure (valid, not an error)', () => {
    const item = makeItem({
      id: 'w',
      kind: 'transport',
      title: 'AKL → HNL',
      start_local: '2026-05-01T21:00',
      start_tz: 'Pacific/Auckland',
      end_local: '2026-05-01T08:00',
      end_tz: 'Pacific/Honolulu',
    });
    const model = buildTransportRowModel(item, detail(), 'Pacific/Auckland');
    expect(model.westbound).toBe(true);
    expect(model.arriveBadge).toBeNull();
    expect(model.westboundNote).toBe('Yerel saatle kalkıştan önce varıyor · süre 9 sa');
    expect(model.accessibilityLabel).toContain('Yerel saatle kalkıştan önce varıyor');
  });

  it('shows -1 as a typographic minus badge', () => {
    const item = makeItem({
      id: 'm',
      kind: 'transport',
      title: 'HNL → AKL',
      start_local: '2026-05-02T10:00',
      start_tz: 'Pacific/Auckland',
      end_local: '2026-05-01T20:00',
      end_tz: 'Pacific/Honolulu',
    });
    const model = buildTransportRowModel(item, detail(), 'Pacific/Auckland');
    expect(model.arriveBadge).toBe('−1');
    expect(model.accessibilityLabel).toContain('bir önceki gün');
  });

  it('reads the offset in words and spells no codes in the label', () => {
    const label = buildTransportRowModel(flight, detail(), 'Europe/Budapest').accessibilityLabel;
    expect(label).toBe(
      'Uçuş, Turkish Airlines TK1035, İstanbul ile Budapeşte arası. Kalkış 22:30 İstanbul saati. ' +
        'Varış ertesi gün 00:40 Budapeşte saati. Süre 3 saat 10 dakika. Koltuk 14C',
    );
    expect(label).not.toContain('IST');
  });

  it('handles an untimed transport', () => {
    const model = buildTransportRowModel(
      makeItem({ id: 'u', kind: 'transport', title: 'Tren' }),
      detail({ mode: 'train', from_code: null, to_code: null, from_name: null }),
      'x',
    );
    expect(model.departTime).toBeNull();
    expect(model.durationLabel).toBeNull();
    expect(model.accessibilityLabel).toContain('Kalkış saati belli değil');
  });
});

describe('offset words', () => {
  it('maps -1, 0, +1, +2', () => {
    expect([-1, 0, 1, 2].map(offsetBadge)).toEqual(['−1', null, '+1', '+2']);
    expect([-1, 0, 1, 2].map(offsetSpoken)).toEqual([
      'bir önceki gün',
      null,
      'ertesi gün',
      '2 gün sonra',
    ]);
  });
  it('spells booking codes', () => {
    expect(spellOut('ABC123')).toBe('A B C 1 2 3');
  });
});

describe('derived arrival helpers', () => {
  const row = arrivalRowFor(flight, detail());
  if (row === null) throw new Error('fixture must produce an arrival row');

  it('titles the row and reads it as coming from the previous day', () => {
    expect(arrivalRouteTitle(row)).toBe('IST → BUD');
    const label = arrivalAccessibilityLabel(row);
    expect(label.startsWith('Varış, önceki günden:')).toBe(true);
    expect(label).toContain('ertesi gün');
    expect(label).toContain('00:40 Budapeşte saati');
  });
});

describe('zone helpers', () => {
  it('names a zone by its first listed city, else by the zone place', () => {
    expect(zoneCityName('Europe/Budapest')).toBe('Budapeşte');
    expect(zoneCityName('Antarctica/Troll')).toBe('Troll');
  });

  it('device note is null when the device clock agrees, and shows the device time otherwise', () => {
    // Budapest in May is UTC+2.
    expect(deviceTimeNote('2026-05-01T12:00', 'Europe/Budapest', () => 120)).toBeNull();
    expect(deviceTimeNote('2026-05-01T12:00', 'Europe/Budapest', () => 180)).toBe(
      'Senin saatinle 13:00',
    );
    expect(deviceTimeNote('2026-05-01T23:30', 'Europe/Budapest', () => 180)).toBe(
      'Senin saatinle 00:30 (2 May)',
    );
  });

  it('labels a city clock with its UTC offset', () => {
    // 2026-05-01T10:00:00Z
    const now = Date.UTC(2026, 4, 1, 10, 0);
    expect(cityClockLabel('Europe/Budapest', now)).toBe('UTC+2 · şu an 12:00');
    expect(cityClockLabel('Asia/Kathmandu', now)).toBe('UTC+5:45 · şu an 15:45');
    expect(cityClockLabel('America/New_York', now)).toBe('UTC−4 · şu an 06:00');
  });

  it('keeps a whole-hour offset when now is mid-minute', () => {
    const now = Date.UTC(2026, 4, 1, 10, 53, 41, 500);
    expect(cityClockLabel('Europe/Istanbul', now)).toBe('UTC+3 · şu an 13:53');
    expect(cityClockLabel('Asia/Kathmandu', now)).toBe('UTC+5:45 · şu an 16:38');
  });
});
