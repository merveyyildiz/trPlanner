import { describe, expect, it } from 'vitest';
import type { IanaZone, IsoInstant, LocalDateTime } from '../branded-types.js';
import { fromInstant } from '../time/conversions.js';
import { buildReminderContent, zoneCityLabel } from './content.js';
import { suggestedReminderOffset } from './defaults.js';
import { computeDesiredNotifications } from './desired.js';
import { reminderFireAt, resolveReminderEvent } from './fire-time.js';
import { fnv1a32, reminderKey } from './key.js';
import type {
  ReminderItemLike,
  ReminderLike,
  ReminderSource,
  ReminderStayLike,
  ReminderTransportLike,
} from './types.js';

const NOW = new Date('2026-05-01T00:00:00Z');
const local = (s: string): LocalDateTime => s as LocalDateTime;
const zone = (s: string): IanaZone => s as IanaZone;

function uuid(n: number): string {
  return `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
}

function reminder(over: Partial<ReminderLike> = {}): ReminderLike {
  return {
    id: uuid(1),
    trip_id: uuid(900),
    item_id: uuid(100),
    stay_id: null,
    anchor: 'start',
    offset_minutes: 180,
    enabled: true,
    ...over,
  };
}

function item(over: Partial<ReminderItemLike> = {}): ReminderItemLike {
  return {
    id: uuid(100),
    kind: 'activity',
    day_id: uuid(500),
    title: 'Kolezyum turu',
    start_local: '2026-05-14T10:15',
    start_tz: 'Europe/Istanbul',
    location_text: null,
    ...over,
  };
}

function itemSource(
  r: Partial<ReminderLike> = {},
  i: Partial<ReminderItemLike> = {},
  transport: ReminderTransportLike | null = null,
): ReminderSource {
  return { reminder: reminder(r), item: item(i), transport };
}

function stay(over: Partial<ReminderStayLike> = {}): ReminderStayLike {
  return {
    id: uuid(200),
    name: 'Hotel Astoria',
    address: 'Kossuth Lajos u. 19',
    timezone: 'Europe/Budapest',
    check_in_date: '2026-05-12',
    check_in_time: '15:00',
    check_out_date: '2026-05-16',
    check_out_time: '11:00',
    ...over,
  };
}

function staySource(
  r: Partial<ReminderLike> = {},
  s: Partial<ReminderStayLike> = {},
): ReminderSource {
  return {
    reminder: reminder({ item_id: null, stay_id: uuid(200), anchor: 'check_in', ...r }),
    stay: stay(s),
  };
}

const FLIGHT: ReminderTransportLike = {
  mode: 'flight',
  number: 'TK1035',
  from_name: 'İstanbul Havalimanı',
  to_name: 'Budapeşte',
  from_code: 'IST',
  to_code: 'BUD',
  terminal: '1',
  gate: 'F4',
  platform: null,
};

describe('resolveReminderEvent', () => {
  it('uses the item start with its own zone', () => {
    expect(resolveReminderEvent({ type: 'item', item: item() }, 'start')).toEqual({
      ok: true,
      event: { local: '2026-05-14T10:15', tz: 'Europe/Istanbul' },
    });
  });

  it('uses check-in and check-out date + time in the stay zone', () => {
    const target = { type: 'stay', stay: stay() } as const;
    expect(resolveReminderEvent(target, 'check_in')).toEqual({
      ok: true,
      event: { local: '2026-05-12T15:00', tz: 'Europe/Budapest' },
    });
    expect(resolveReminderEvent(target, 'check_out')).toEqual({
      ok: true,
      event: { local: '2026-05-16T11:00', tz: 'Europe/Budapest' },
    });
  });

  it.each([
    ['an untimed item', { start_local: null, start_tz: null }, 'no_time'],
    ['an idea (no day)', { day_id: null }, 'idea'],
  ] as const)('is inactive for %s', (_name, over, reason) => {
    expect(resolveReminderEvent({ type: 'item', item: item(over) }, 'start')).toEqual({
      ok: false,
      reason,
    });
  });

  it('is inactive for a stay without the requested time and for a mismatched anchor', () => {
    const noIn = { type: 'stay', stay: stay({ check_in_time: null }) } as const;
    expect(resolveReminderEvent(noIn, 'check_in')).toEqual({ ok: false, reason: 'no_time' });
    expect(resolveReminderEvent(noIn, 'check_out').ok).toBe(true);
    expect(resolveReminderEvent(noIn, 'start')).toEqual({ ok: false, reason: 'anchor_mismatch' });
    expect(resolveReminderEvent({ type: 'item', item: item() }, 'check_in')).toEqual({
      ok: false,
      reason: 'anchor_mismatch',
    });
  });
});

describe('reminderFireAt', () => {
  it('subtracts the offset from the event instant in the event zone (flight 22:30 IST, 3 h)', () => {
    const fire = reminderFireAt(
      { local: local('2026-05-10T22:30'), tz: zone('Europe/Istanbul') },
      180,
    );
    expect(fire).toBe('2026-05-10T16:30:00.000Z');
    expect(fromInstant(fire, zone('Europe/Istanbul'))).toBe('2026-05-10T19:30');
  });

  it('does not depend on the device zone (event Istanbul, any TZ env)', () => {
    const fire = reminderFireAt(
      { local: local('2026-05-14T10:15'), tz: zone('Europe/Istanbul') },
      0,
    );
    expect(fire).toBe('2026-05-14T07:15:00.000Z');
  });

  it('resolves a DST gap event forward (Berlin 02:30 on spring-forward -> 03:30 CEST)', () => {
    const fire = reminderFireAt({ local: local('2026-03-29T02:30'), tz: zone('Europe/Berlin') }, 0);
    expect(fire).toBe('2026-03-29T01:30:00.000Z');
  });

  it('resolves a DST overlap event to the earlier occurrence (Berlin 02:30 on fall-back)', () => {
    const fire = reminderFireAt({ local: local('2026-10-25T02:30'), tz: zone('Europe/Berlin') }, 0);
    expect(fire).toBe('2026-10-25T00:30:00.000Z');
  });

  it('counts 24 real hours across a DST night (wall clock shifts by one hour)', () => {
    const fire = reminderFireAt(
      { local: local('2026-03-29T12:00'), tz: zone('Europe/Berlin') },
      1440,
    );
    expect(fire).toBe('2026-03-28T10:00:00.000Z');
    expect(fromInstant(fire, zone('Europe/Berlin'))).toBe('2026-03-28T11:00');
  });

  it('handles 45-minute and date-line zones (Kathmandu, Auckland)', () => {
    expect(
      reminderFireAt({ local: local('2026-05-14T10:00'), tz: zone('Asia/Kathmandu') }, 60),
    ).toBe('2026-05-14T03:15:00.000Z');
    expect(
      reminderFireAt({ local: local('2026-05-14T10:00'), tz: zone('Pacific/Auckland') }, 30),
    ).toBe('2026-05-13T21:30:00.000Z');
  });

  it('supports the offset bounds 0 and 7 days', () => {
    const event = { local: local('2026-05-14T10:00'), tz: zone('Europe/Istanbul') };
    expect(reminderFireAt(event, 0)).toBe('2026-05-14T07:00:00.000Z');
    expect(reminderFireAt(event, 10_080)).toBe('2026-05-07T07:00:00.000Z');
  });
});

describe('computeDesiredNotifications', () => {
  it('schedules a future reminder with its computed instant, key and text', () => {
    const { desired, skipped } = computeDesiredNotifications({
      sources: [itemSource()],
      now: NOW,
    });
    expect(skipped).toEqual([]);
    expect(desired).toHaveLength(1);
    expect(desired[0]).toMatchObject({
      reminderId: uuid(1),
      tripId: uuid(900),
      targetType: 'item',
      targetId: uuid(100),
      anchor: 'start',
      fireAt: '2026-05-14T04:15:00.000Z',
      title: 'Kolezyum turu · 10:15 (İstanbul saati)',
    });
  });

  it('drops past reminders, including fireAt == now, and keeps one a millisecond ahead', () => {
    const fireMs = Date.parse('2026-05-14T04:15:00.000Z');
    const at = computeDesiredNotifications({ sources: [itemSource()], now: new Date(fireMs) });
    expect(at.desired).toEqual([]);
    expect(at.skipped).toEqual([{ reminderId: uuid(1), reason: 'past' }]);
    const before = computeDesiredNotifications({
      sources: [itemSource()],
      now: new Date(fireMs - 1),
    });
    expect(before.desired).toHaveLength(1);
  });

  it('drops a reminder whose event is in the future but whose fire time has passed', () => {
    const now = new Date('2026-05-14T05:00:00Z');
    const { desired, skipped } = computeDesiredNotifications({
      sources: [itemSource({ offset_minutes: 180 })],
      now,
    });
    expect(desired).toEqual([]);
    expect(skipped[0]?.reason).toBe('past');
  });

  it('reports the key of an overdue (past fire time) live reminder, with the same key it had before', () => {
    const fireMs = Date.parse('2026-05-14T04:15:00.000Z');
    const before = computeDesiredNotifications({
      sources: [itemSource()],
      now: new Date(fireMs - 60_000),
    });
    const after = computeDesiredNotifications({
      sources: [itemSource()],
      now: new Date(fireMs + 30 * 60_000),
    });
    expect(after.desired).toEqual([]);
    expect(after.overdueKeys).toEqual([before.desired[0]?.key]);
    expect(before.overdueKeys).toEqual([]);
  });

  it('does not report overdue keys for disabled or inactive reminders, and changes the key when the event moves', () => {
    const now = new Date('2026-05-14T05:00:00Z');
    const none = computeDesiredNotifications({
      sources: [
        itemSource({ id: uuid(2), enabled: false }),
        itemSource({ id: uuid(3) }, { day_id: null }),
        itemSource({ id: uuid(4) }, { start_local: null, start_tz: null }),
      ],
      now,
    });
    expect(none.overdueKeys).toEqual([]);
    const original = computeDesiredNotifications({ sources: [itemSource()], now }).overdueKeys;
    const moved = computeDesiredNotifications({
      sources: [itemSource({}, { start_local: '2026-05-14T18:15' })],
      now,
    });
    expect(original).toHaveLength(1);
    expect(moved.overdueKeys).toEqual([]);
    expect(moved.desired).toHaveLength(1);
    expect(original).not.toContain(moved.desired[0]?.key);
  });

  it('skips inactive reminders with a reason and keeps the live one', () => {
    const { desired, skipped } = computeDesiredNotifications({
      sources: [
        itemSource({ id: uuid(2) }, { start_local: null, start_tz: null }),
        itemSource({ id: uuid(3) }, { day_id: null }),
        staySource({ id: uuid(4), anchor: 'check_in' }, { check_in_time: null }),
        itemSource({ id: uuid(5), enabled: false }),
        itemSource({ id: uuid(6) }),
      ],
      now: NOW,
    });
    expect(desired.map((d) => d.reminderId)).toEqual([uuid(6)]);
    expect(skipped).toEqual([
      { reminderId: uuid(2), reason: 'no_time' },
      { reminderId: uuid(3), reason: 'idea' },
      { reminderId: uuid(4), reason: 'no_time' },
      { reminderId: uuid(5), reason: 'disabled' },
    ]);
  });

  it('collapses identical (target, fireAt) pairs and keeps the smallest id', () => {
    const { desired, skipped } = computeDesiredNotifications({
      sources: [
        itemSource({ id: uuid(9) }),
        itemSource({ id: uuid(7) }),
        itemSource({ id: uuid(8) }),
      ],
      now: NOW,
    });
    expect(desired.map((d) => d.reminderId)).toEqual([uuid(7)]);
    expect(skipped.map((s) => [s.reminderId, s.reason]).sort()).toEqual([
      [uuid(8), 'duplicate'],
      [uuid(9), 'duplicate'],
    ]);
  });

  it('does not collapse different targets at the same instant', () => {
    const { desired } = computeDesiredNotifications({
      sources: [
        itemSource({ id: uuid(1) }),
        itemSource({ id: uuid(2), item_id: uuid(101) }, { id: uuid(101) }),
      ],
      now: NOW,
    });
    expect(desired).toHaveLength(2);
  });

  it('takes the nearest 50 of 70 by instant and reports the rest as over the limit', () => {
    const sources: ReminderSource[] = [];
    for (let n = 0; n < 70; n += 1) {
      const day = String(1 + (n % 28)).padStart(2, '0');
      const hour = String(Math.floor(n / 28) * 4 + 6).padStart(2, '0');
      sources.push(
        itemSource(
          { id: uuid(1000 + n), item_id: uuid(2000 + n) },
          { id: uuid(2000 + n), start_local: `2026-06-${day}T${hour}:00` },
        ),
      );
    }
    // Shuffled input must not change the result.
    const shuffled = [...sources].reverse();
    const a = computeDesiredNotifications({ sources, now: NOW });
    const b = computeDesiredNotifications({ sources: shuffled, now: NOW });
    expect(a.desired).toHaveLength(50);
    expect(a.skipped.filter((s) => s.reason === 'over_limit')).toHaveLength(20);
    expect(b.desired.map((d) => d.key)).toEqual(a.desired.map((d) => d.key));
    const instants = a.desired.map((d) => Date.parse(d.fireAt));
    expect([...instants].sort((x, y) => x - y)).toEqual(instants);
    const droppedIds = new Set(
      a.skipped.filter((s) => s.reason === 'over_limit').map((s) => s.reminderId),
    );
    const lastKept = instants[instants.length - 1] ?? 0;
    for (const source of sources) {
      if (!droppedIds.has(source.reminder.id)) continue;
      const fire = Date.parse(
        reminderFireAt(
          {
            local: local((source as { item: ReminderItemLike }).item.start_local ?? ''),
            tz: zone('Europe/Istanbul'),
          },
          180,
        ),
      );
      expect(fire).toBeGreaterThanOrEqual(lastKept);
    }
  });

  it('honours a custom limit', () => {
    const { desired } = computeDesiredNotifications({
      sources: [itemSource({ id: uuid(1) }), itemSource({ id: uuid(2), offset_minutes: 60 })],
      now: NOW,
      limit: 1,
    });
    expect(desired).toHaveLength(1);
    expect(desired[0]?.reminderId).toBe(uuid(1));
  });

  it('uses the stay zone for check-in and check-out reminders', () => {
    const { desired } = computeDesiredNotifications({
      sources: [
        staySource({ id: uuid(1), anchor: 'check_in', offset_minutes: 180 }),
        staySource({ id: uuid(2), anchor: 'check_out', offset_minutes: 60 }),
      ],
      now: NOW,
    });
    expect(desired.map((d) => [d.anchor, d.fireAt, d.targetType])).toEqual([
      ['check_in', '2026-05-12T10:00:00.000Z', 'stay'],
      ['check_out', '2026-05-16T08:00:00.000Z', 'stay'],
    ]);
  });
});

describe('reminderKey', () => {
  const content = { title: 'T', body: 'B' };
  const fire = '2026-05-14T04:15:00.000Z' as IsoInstant;

  it('has the documented shape and is stable across runs', () => {
    const key = reminderKey(uuid(1), fire, content);
    expect(key).toBe(`rem:${uuid(1)}:${Date.parse(fire) / 60_000}:${fnv1a32('T\u001fB')}`);
    expect(reminderKey(uuid(1), fire, { ...content })).toBe(key);
  });

  it('changes when the time, the reminder or the visible text changes', () => {
    const base = reminderKey(uuid(1), fire, content);
    expect(reminderKey(uuid(1), '2026-05-14T04:16:00.000Z' as IsoInstant, content)).not.toBe(base);
    expect(reminderKey(uuid(2), fire, content)).not.toBe(base);
    expect(reminderKey(uuid(1), fire, { title: 'T2', body: 'B' })).not.toBe(base);
    expect(reminderKey(uuid(1), fire, { title: 'T', body: 'B2' })).not.toBe(base);
    expect(reminderKey(uuid(1), fire, { title: 'TB', body: '' })).not.toBe(
      reminderKey(uuid(1), fire, { title: 'T', body: 'B' }),
    );
  });

  it('computed keys follow event time, offset and item name, and ignore seconds-level jitter', () => {
    const key = (r: Partial<ReminderLike>, i: Partial<ReminderItemLike>) =>
      computeDesiredNotifications({ sources: [itemSource(r, i)], now: NOW }).desired[0]?.key;
    const base = key({}, {});
    expect(key({}, {})).toBe(base);
    expect(key({}, { start_local: '2026-05-14T10:30' })).not.toBe(base);
    expect(key({ offset_minutes: 60 }, {})).not.toBe(base);
    expect(key({}, { title: 'Başka tur' })).not.toBe(base);
    expect(key({}, { location_text: 'Piazza del Colosseo' })).not.toBe(base);
  });

  it('fnv1a32 matches the reference vectors', () => {
    expect(fnv1a32('')).toBe('811c9dc5');
    expect(fnv1a32('a')).toBe('e40c292c');
    expect(fnv1a32('foobar')).toBe('bf9cf968');
  });
});

describe('buildReminderContent', () => {
  const eventIst = { local: local('2026-05-14T10:15'), tz: zone('Europe/Istanbul') };

  it('builds a flight title with the departure time and the event city, and a route + terminal body', () => {
    const source = itemSource({}, { kind: 'transport', title: 'TK1035' }, FLIGHT);
    const fire = reminderFireAt(eventIst, 180);
    expect(buildReminderContent(source, eventIst, fire)).toEqual({
      title: 'Uçuş TK1035 · 10:15 kalkış (İstanbul saati)',
      body: 'İstanbul Havalimanı – Budapeşte · Terminal 1, Kapı F4',
    });
  });

  it('adds "yarın" or the date when the event is on a later day than the fire time', () => {
    const source = itemSource({}, { kind: 'transport', title: 'TK1035' }, FLIGHT);
    expect(buildReminderContent(source, eventIst, reminderFireAt(eventIst, 1440)).title).toBe(
      'Uçuş TK1035 · yarın 10:15 kalkış (İstanbul saati)',
    );
    expect(buildReminderContent(source, eventIst, reminderFireAt(eventIst, 4320)).title).toBe(
      'Uçuş TK1035 · 14 May Per 10:15 kalkış (İstanbul saati)',
    );
  });

  it('never includes booking ref, seat, coach, cost or note text even if the row carries them', () => {
    const richTransport = {
      ...FLIGHT,
      booking_ref: 'PNR-SECRET',
      seat: '12A',
      coach: '7',
      cost_minor: 123456,
    };
    const richItem = {
      ...item({ kind: 'transport', title: 'TK1035' }),
      booking_ref: 'PNR-SECRET',
      booking_url: 'https://secret.example/x',
      description: 'NOTE-SECRET',
      cost_minor: 123456,
    };
    const source: ReminderSource = {
      reminder: reminder(),
      item: richItem,
      transport: richTransport,
    };
    const { title, body } = buildReminderContent(source, eventIst, reminderFireAt(eventIst, 180));
    const text = `${title} ${body}`;
    for (const secret of ['PNR-SECRET', 'secret.example', 'NOTE-SECRET', '12A', '123456']) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toContain('Koltuk');
  });

  it('uses the mode word, falls back to the title and skips empty body fields', () => {
    const train: ReminderTransportLike = {
      ...FLIGHT,
      mode: 'train',
      number: null,
      terminal: null,
      gate: null,
      platform: '12',
      from_name: null,
      from_code: 'ROM',
      to_name: 'Firenze',
      to_code: null,
    };
    const source = itemSource({}, { kind: 'transport', title: 'FR 9615' }, train);
    expect(buildReminderContent(source, eventIst, reminderFireAt(eventIst, 60))).toEqual({
      title: 'Tren FR 9615 · 10:15 kalkış (İstanbul saati)',
      body: 'ROM, Peron 12 – Firenze',
    });
  });

  it('puts the platform after the departure point (spec S4 train example)', () => {
    const train: ReminderTransportLike = {
      ...FLIGHT,
      mode: 'train',
      number: 'FR 9615',
      terminal: null,
      gate: null,
      platform: '12',
      from_name: 'Roma Termini',
      to_name: 'Firenze',
    };
    const source = itemSource({}, { kind: 'transport', title: 'FR 9615' }, train);
    expect(buildReminderContent(source, eventIst, reminderFireAt(eventIst, 60)).body).toBe(
      'Roma Termini, Peron 12 – Firenze',
    );
  });

  it('keeps the platform as a where-part when there is no departure point', () => {
    const train: ReminderTransportLike = {
      ...FLIGHT,
      mode: 'train',
      terminal: null,
      gate: null,
      platform: '12',
      from_name: null,
      from_code: null,
      to_name: 'Firenze',
    };
    const source = itemSource({}, { kind: 'transport', title: 'FR 9615' }, train);
    expect(buildReminderContent(source, eventIst, reminderFireAt(eventIst, 60)).body).toBe(
      'Firenze · Peron 12',
    );
  });

  it('falls back to the event date when there is nothing to put in the body', () => {
    const source = itemSource({}, { title: 'Serbest zaman' });
    expect(buildReminderContent(source, eventIst, reminderFireAt(eventIst, 30)).body).toBe(
      '14 May Per',
    );
  });

  it('uses only the location for a meal body (no party size)', () => {
    const source = itemSource(
      {},
      { kind: 'meal', title: 'Café Central', location_text: 'Herrengasse 14' },
    );
    const event = { local: local('2026-05-14T19:30'), tz: zone('Europe/Vienna') };
    expect(buildReminderContent(source, event, reminderFireAt(event, 30))).toEqual({
      title: 'Café Central · 19:30 (Viyana saati)',
      body: 'Herrengasse 14',
    });
  });

  it('builds stay check-in and check-out text with the stay city and address', () => {
    const inEvent = { local: local('2026-05-12T15:00'), tz: zone('Europe/Budapest') };
    const outEvent = { local: local('2026-05-16T11:00'), tz: zone('Europe/Budapest') };
    const source = staySource();
    expect(buildReminderContent(source, inEvent, reminderFireAt(inEvent, 180))).toEqual({
      title: 'Hotel Astoria · giriş 15:00 (Budapeşte saati)',
      body: 'Kossuth Lajos u. 19',
    });
    const out = staySource({ anchor: 'check_out' });
    expect(buildReminderContent(out, outEvent, reminderFireAt(outEvent, 1440)).title).toBe(
      'Hotel Astoria · çıkış yarın 11:00 (Budapeşte saati)',
    );
  });

  it('labels zones by city, with a fallback for unknown zones', () => {
    expect(zoneCityLabel('Europe/Rome')).toBe('Roma');
    expect(zoneCityLabel('America/New_York')).toBe('New York');
    expect(zoneCityLabel('UTC')).toBe('UTC');
  });
});

describe('suggestedReminderOffset', () => {
  it('follows ADR 0022', () => {
    expect(
      suggestedReminderOffset({ type: 'item', kind: 'transport', transportMode: 'flight' }),
    ).toBe(180);
    for (const mode of ['train', 'bus', 'ferry', 'car', 'other', null]) {
      expect(
        suggestedReminderOffset({ type: 'item', kind: 'transport', transportMode: mode }),
      ).toBe(60);
    }
    expect(suggestedReminderOffset({ type: 'stay', anchor: 'check_in' })).toBe(180);
    expect(suggestedReminderOffset({ type: 'stay', anchor: 'check_out' })).toBe(60);
    for (const kind of ['meal', 'activity', 'place', 'note', 'stay_event']) {
      expect(suggestedReminderOffset({ type: 'item', kind, transportMode: null })).toBe(30);
    }
  });
});
