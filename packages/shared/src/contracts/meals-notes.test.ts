import { describe, expect, it } from 'vitest';
import { MealDetailsCreatePatch, MealDetailsUpdatePatch } from './meals.js';
import { NoteCreatePatch, NoteUpdatePatch } from './notes.js';
import { SYNC_ENTITIES_PUSH_ORDER } from './sync.js';

const TRIP = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';

describe('MealDetailsCreatePatch', () => {
  it('defaults every detail to null', () => {
    expect(MealDetailsCreatePatch.parse({ trip_id: TRIP })).toEqual({
      trip_id: TRIP,
      meal_type: null,
      party_size: null,
      website: null,
    });
  });

  it.each([
    { meal_type: 'tea' },
    { party_size: 0 },
    { party_size: 31 },
    { party_size: 2.5 },
    { website: 'ftp://x.com' },
    { website: 'not a url' },
    { extra: 1 },
  ])('rejects %j', (bad) => {
    expect(MealDetailsCreatePatch.safeParse({ trip_id: TRIP, ...bad }).success).toBe(false);
  });

  it('accepts the boundaries', () => {
    const ok = MealDetailsCreatePatch.safeParse({
      trip_id: TRIP,
      meal_type: 'drinks',
      party_size: 30,
      website: 'https://cafe.example/menu',
    });
    expect(ok.success).toBe(true);
    expect(MealDetailsUpdatePatch.safeParse({ party_size: null }).success).toBe(true);
  });
});

describe('NoteCreatePatch', () => {
  it('creates a trip-level note by default', () => {
    expect(NoteCreatePatch.parse({ trip_id: TRIP, body: 'Visa folder in the red bag' })).toEqual({
      trip_id: TRIP,
      day_id: null,
      item_id: null,
      stay_id: null,
      body: 'Visa folder in the red bag',
      pinned: false,
    });
  });

  it('rejects more than one target, empty and oversized bodies', () => {
    expect(
      NoteCreatePatch.safeParse({ trip_id: TRIP, day_id: OTHER, item_id: OTHER, body: 'x' })
        .success,
    ).toBe(false);
    expect(NoteCreatePatch.safeParse({ trip_id: TRIP, body: '' }).success).toBe(false);
    expect(NoteCreatePatch.safeParse({ trip_id: TRIP, body: 'a'.repeat(10_001) }).success).toBe(
      false,
    );
    expect(NoteCreatePatch.safeParse({ trip_id: TRIP, body: 'a'.repeat(10_000) }).success).toBe(
      true,
    );
  });

  it('does not allow targets to change on update', () => {
    expect(NoteUpdatePatch.safeParse({ day_id: OTHER }).success).toBe(false);
    expect(NoteUpdatePatch.safeParse({ pinned: true }).success).toBe(true);
  });
});

describe('sync registry', () => {
  it('pushes details and notes after all their parents', () => {
    const order = SYNC_ENTITIES_PUSH_ORDER;
    const idx = (e: string) => order.indexOf(e as (typeof order)[number]);
    expect(idx('meal_details')).toBeGreaterThan(idx('itinerary_items'));
    for (const parent of ['trips', 'trip_days', 'itinerary_items', 'stays']) {
      expect(idx('notes')).toBeGreaterThan(idx(parent));
    }
  });
});
