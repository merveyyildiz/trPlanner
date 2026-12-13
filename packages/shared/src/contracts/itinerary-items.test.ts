import { describe, expect, it } from 'vitest';
import {
  ItineraryItemCreatePatch,
  ItineraryItemUpdatePatch,
  itemTimingIssue,
} from './itinerary-items.js';
import { SYNC_ENTITIES_PUSH_ORDER, SYNC_ENTITY_REGISTRY } from './sync.js';

const TRIP = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

function create(overrides: Record<string, unknown> = {}) {
  return ItineraryItemCreatePatch.safeParse({
    trip_id: TRIP,
    kind: 'activity',
    title: 'Colosseum',
    sort_key: 'a0',
    ...overrides,
  });
}

describe('ItineraryItemCreatePatch', () => {
  it('defaults every optional field to null', () => {
    const parsed = create();
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({
      day_id: null,
      description: null,
      start_local: null,
      start_tz: null,
      end_local: null,
      end_tz: null,
      duration_minutes: null,
      location_text: null,
      cost_minor: null,
      cost_currency: null,
      booking_ref: null,
      booking_url: null,
    });
  });

  it('accepts a fully populated item', () => {
    expect(
      create({
        day_id: TRIP,
        start_local: '2026-05-10T09:30',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T11:00',
        end_tz: 'Europe/Rome',
        duration_minutes: 90,
        location_text: 'Piazza del Colosseo',
        cost_minor: 1800,
        cost_currency: 'EUR',
        booking_ref: 'ABC123',
        booking_url: 'https://example.com/ticket',
      }).success,
    ).toBe(true);
  });

  it('rejects unknown kinds, user_id and other unknown keys', () => {
    expect(create({ kind: 'hotel' }).success).toBe(false);
    expect(create({ user_id: TRIP }).success).toBe(false);
    expect(create({ version: 5 }).success).toBe(false);
  });

  it('validates every kind', () => {
    for (const kind of ['place', 'meal', 'transport', 'stay_event', 'activity', 'note']) {
      expect(create({ kind }).success).toBe(true);
    }
  });

  it('requires local time and zone together', () => {
    expect(create({ start_local: '2026-05-10T09:30' }).success).toBe(false);
    expect(create({ start_tz: 'Europe/Rome' }).success).toBe(false);
    expect(
      create({
        start_local: '2026-05-10T09:30',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T10:00',
      }).success,
    ).toBe(false);
  });

  it('rejects an end without a start', () => {
    expect(create({ end_local: '2026-05-10T10:00', end_tz: 'Europe/Rome' }).success).toBe(false);
  });

  it('rejects malformed or impossible local datetimes and invalid zones', () => {
    for (const bad of [
      '2026-05-10 09:30',
      '2026-05-10T9:30',
      '2026-02-30T09:30',
      '2026-05-10T24:00',
    ]) {
      expect(create({ start_local: bad, start_tz: 'Europe/Rome' }).success).toBe(false);
    }
    expect(create({ start_local: '2026-05-10T09:30', start_tz: 'Mars/Olympus' }).success).toBe(
      false,
    );
    expect(create({ start_local: '2026-05-10T09:30', start_tz: '+03:00' }).success).toBe(false);
  });

  it('compares end and start as instants, not clock strings', () => {
    // 10:00 Tokyo is before 09:00 Rome in real time.
    expect(
      create({
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T10:00',
        end_tz: 'Asia/Tokyo',
      }).success,
    ).toBe(false);
    // Westbound flight: arrival clock 12:30 is later in real time than 10:00 departure.
    expect(
      create({
        kind: 'transport',
        start_local: '2026-01-15T10:00',
        start_tz: 'Europe/London',
        end_local: '2026-01-15T12:30',
        end_tz: 'America/New_York',
      }).success,
    ).toBe(true);
    // Arrival earlier on the clock than the departure is fine when the zone is behind.
    expect(
      create({
        start_local: '2026-01-15T22:00',
        start_tz: 'Europe/London',
        end_local: '2026-01-15T20:00',
        end_tz: 'America/Los_Angeles',
      }).success,
    ).toBe(true);
    expect(
      create({
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T08:59',
        end_tz: 'Europe/Rome',
      }).success,
    ).toBe(false);
  });

  it('allows end equal to start', () => {
    expect(
      create({
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T09:00',
        end_tz: 'Europe/Rome',
      }).success,
    ).toBe(true);
  });

  it('requires cost and currency together, as minor units and ISO 4217', () => {
    expect(create({ cost_minor: 100 }).success).toBe(false);
    expect(create({ cost_currency: 'EUR' }).success).toBe(false);
    expect(create({ cost_minor: 10.5, cost_currency: 'EUR' }).success).toBe(false);
    expect(create({ cost_minor: -1, cost_currency: 'EUR' }).success).toBe(false);
    expect(create({ cost_minor: 100, cost_currency: 'eur' }).success).toBe(false);
    expect(create({ cost_minor: 100, cost_currency: 'EURO' }).success).toBe(false);
    expect(create({ cost_minor: 0, cost_currency: 'EUR' }).success).toBe(true);
  });

  it('limits lengths and ranges', () => {
    expect(create({ title: '   ' }).success).toBe(false);
    expect(create({ title: 'x'.repeat(201) }).success).toBe(false);
    expect(create({ description: 'x'.repeat(5001) }).success).toBe(false);
    expect(create({ location_text: 'x'.repeat(501) }).success).toBe(false);
    expect(create({ booking_ref: 'x'.repeat(101) }).success).toBe(false);
    expect(create({ duration_minutes: 0 }).success).toBe(false);
    expect(create({ duration_minutes: 10081 }).success).toBe(false);
    expect(create({ duration_minutes: 10080 }).success).toBe(true);
    expect(create({ sort_key: '' }).success).toBe(false);
  });

  it('accepts only http(s) booking urls', () => {
    expect(create({ booking_url: 'https://example.com/x' }).success).toBe(true);
    expect(create({ booking_url: 'http://example.com/x' }).success).toBe(true);
    expect(create({ booking_url: 'javascript:alert(1)' }).success).toBe(false);
    expect(create({ booking_url: 'ftp://example.com' }).success).toBe(false);
    expect(create({ booking_url: 'not a url' }).success).toBe(false);
  });
});

describe('ItineraryItemUpdatePatch', () => {
  it('accepts partial patches and null to clear', () => {
    expect(ItineraryItemUpdatePatch.safeParse({ title: 'New' }).success).toBe(true);
    expect(ItineraryItemUpdatePatch.safeParse({ day_id: null, sort_key: 'a1' }).success).toBe(true);
    expect(ItineraryItemUpdatePatch.safeParse({ description: null }).success).toBe(true);
  });

  it('rejects trip_id (immutable) and unknown keys', () => {
    expect(ItineraryItemUpdatePatch.safeParse({ trip_id: TRIP }).success).toBe(false);
    expect(ItineraryItemUpdatePatch.safeParse({ user_id: TRIP }).success).toBe(false);
  });

  it('requires pairs to travel together', () => {
    expect(ItineraryItemUpdatePatch.safeParse({ start_local: '2026-05-10T09:00' }).success).toBe(
      false,
    );
    expect(ItineraryItemUpdatePatch.safeParse({ start_tz: 'Europe/Rome' }).success).toBe(false);
    expect(
      ItineraryItemUpdatePatch.safeParse({ start_local: null, start_tz: 'Europe/Rome' }).success,
    ).toBe(false);
    expect(ItineraryItemUpdatePatch.safeParse({ start_local: null, start_tz: null }).success).toBe(
      true,
    );
    expect(ItineraryItemUpdatePatch.safeParse({ cost_minor: 5 }).success).toBe(false);
    expect(
      ItineraryItemUpdatePatch.safeParse({ cost_minor: 5, cost_currency: 'USD' }).success,
    ).toBe(true);
    expect(
      ItineraryItemUpdatePatch.safeParse({ cost_minor: null, cost_currency: null }).success,
    ).toBe(true);
  });

  it('checks end vs start when the whole timing is in the patch', () => {
    expect(
      ItineraryItemUpdatePatch.safeParse({
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
        end_local: '2026-05-10T08:00',
        end_tz: 'Europe/Rome',
      }).success,
    ).toBe(false);
    expect(
      ItineraryItemUpdatePatch.safeParse({
        start_local: null,
        start_tz: null,
        end_local: '2026-05-10T08:00',
        end_tz: 'Europe/Rome',
      }).success,
    ).toBe(false);
  });
});

describe('itemTimingIssue', () => {
  it('returns null for a valid or untimed item', () => {
    expect(
      itemTimingIssue({ start_local: null, start_tz: null, end_local: null, end_tz: null }),
    ).toBeNull();
    expect(
      itemTimingIssue({
        start_local: '2026-05-10T09:00',
        start_tz: 'Europe/Rome',
        end_local: null,
        end_tz: null,
      }),
    ).toBeNull();
  });

  it('describes the first violated rule', () => {
    expect(
      itemTimingIssue({
        start_local: null,
        start_tz: null,
        end_local: '2026-05-10T09:00',
        end_tz: 'Europe/Rome',
      }),
    ).toMatch(/requires a start/);
  });
});

describe('sync registry', () => {
  it('registers itinerary_items under trip_days', () => {
    expect(SYNC_ENTITY_REGISTRY.itinerary_items).toMatchObject({
      entity: 'itinerary_items',
      tableName: 'itinerary_items',
      parents: ['trip_days'],
    });
  });

  it('registers transport under itinerary_items and stays under trips', () => {
    expect(SYNC_ENTITY_REGISTRY.transport.parents).toEqual(['itinerary_items']);
    expect(SYNC_ENTITY_REGISTRY.stays.parents).toEqual(['trips']);
  });

  it('pushes parents before children in a fixed order', () => {
    expect(SYNC_ENTITIES_PUSH_ORDER).toEqual([
      'trips',
      'destinations',
      'stays',
      'trip_days',
      'itinerary_items',
      'transport',
      'meal_details',
      'notes',
      'reminders',
      'expenses',
      'expense_budgets',
    ]);
    SYNC_ENTITIES_PUSH_ORDER.forEach((name, at) => {
      for (const parent of SYNC_ENTITY_REGISTRY[name].parents) {
        expect(SYNC_ENTITIES_PUSH_ORDER.indexOf(parent as typeof name)).toBeLessThan(at);
      }
    });
  });
});
