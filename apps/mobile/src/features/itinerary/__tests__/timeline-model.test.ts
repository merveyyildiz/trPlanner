/* eslint-disable @typescript-eslint/no-non-null-assertion -- test fixtures: the indexed rows are created in the same test, so they exist */
import { makeItem, ROME, timed } from '@/test-utils/itinerary-fixtures';

import { costTotals, formatDuration, formatMoney, speakDuration } from '../item-format';
import {
  emptyFormValues,
  FORM_MESSAGES,
  maskTime,
  validateItemForm,
  type ItemFormValues,
} from '../item-form';
import {
  buildRowViews,
  neighboursOf,
  outOfOrderMessage,
  rowAccessibilityLabel,
  zoneLine,
} from '../timeline-model';

describe('buildRowViews', () => {
  it('shows start only without duration or end', () => {
    const [view] = buildRowViews([timed('a', '09:30')], ROME, 'day');
    expect(view).toMatchObject({ timeLabel: '09:30', endLabel: null, durationLabel: null });
  });

  it('shows exact span for start + end', () => {
    const [view] = buildRowViews(
      [timed('a', '09:30', { end_local: '2026-05-01T11:00', end_tz: ROME })],
      ROME,
      'day',
    );
    expect(view).toMatchObject({ endLabel: '11:00', durationLabel: '1 sa 30 dk' });
  });

  it('derives an approximate end from start + duration', () => {
    const [view] = buildRowViews([timed('a', '09:30', { duration_minutes: 120 })], ROME, 'day');
    expect(view).toMatchObject({ endLabel: '≈ 11:30', durationLabel: '≈ 2 sa' });
  });

  it('shows a duration-only row as untimed with a duration chip', () => {
    const [view] = buildRowViews([makeItem({ id: 'a', duration_minutes: 120 })], ROME, 'day');
    expect(view).toMatchObject({ timeLabel: null, endLabel: null, durationLabel: '≈ 2 sa' });
  });

  it('marks an end on the next date with +1', () => {
    const [view] = buildRowViews(
      [timed('a', '23:00', { end_local: '2026-05-02T01:30', end_tz: ROME })],
      ROME,
      'day',
    );
    expect(view).toMatchObject({ endLabel: '01:30 +1', durationLabel: '2 sa 30 dk' });
  });

  it('marks an end on the previous local date with a typographic -1 (date line)', () => {
    const [view] = buildRowViews(
      [
        makeItem({
          id: 'a',
          start_local: '2026-05-02T10:00',
          start_tz: 'Pacific/Auckland',
          end_local: '2026-05-01T20:00',
          end_tz: 'Pacific/Honolulu',
        }),
      ],
      'Pacific/Auckland',
      'day',
    );
    expect(view?.endLabel).toBe('20:00 −1');
  });

  it("labels the city when the item's zone differs from the day's zone", () => {
    const [view] = buildRowViews([timed('a', '09:30', { start_tz: 'Europe/Paris' })], ROME, 'day');
    expect(view?.zoneNote).toBe('Paris');
  });

  it('reports an overlap on both rows and a gap before the later row, without reordering', () => {
    const items = [
      timed('a', '09:00', { title: 'Müze', duration_minutes: 120 }),
      timed('b', '10:00', { title: 'Öğle yemeği', duration_minutes: 60 }),
      timed('c', '14:00', { title: 'Akşam' }),
    ];
    const views = buildRowViews(items, ROME, 'day');
    expect(views[0]?.overlapWith).toBe('Öğle yemeği');
    expect(views[1]?.overlapWith).toBe('Müze');
    expect(views[2]?.gapBeforeMinutes).toBe(180);
    expect(views[0]?.gapBeforeMinutes).toBeNull();
  });

  it('flags out-of-order rows but keeps the given order', () => {
    const items = [timed('a', '12:00'), timed('b', '09:00'), timed('c', '15:00')];
    const views = buildRowViews(items, ROME, 'day');
    expect(views.map((v) => v.outOfOrder)).toEqual([true, true, false]);
  });

  it('ideas mode hides times, gaps and overlaps and keeps the old time muted', () => {
    const [view] = buildRowViews([timed('a', '09:30', { duration_minutes: 60 })], ROME, 'ideas');
    expect(view).toMatchObject({
      timeLabel: null,
      keptTimeLabel: '09:30',
      outOfOrder: false,
      gapBeforeMinutes: null,
      durationLabel: '≈ 1 sa',
    });
  });
});

describe('rowAccessibilityLabel', () => {
  it('composes time, title, kind, duration and place', () => {
    const item = timed('a', '09:30', {
      title: 'Kolezyum turu',
      end_local: '2026-05-01T11:00',
      end_tz: ROME,
      location_text: 'Piazza del Colosseo',
    });
    const [view] = buildRowViews([item], ROME, 'day');
    expect(rowAccessibilityLabel(item, view!)).toBe(
      '09:30–11:00, Kolezyum turu, Aktivite, 1 saat 30 dakika, Piazza del Colosseo',
    );
  });

  it('says Saatsiz for untimed rows', () => {
    const item = makeItem({ id: 'a', title: 'Kolezyum turu' });
    const [view] = buildRowViews([item], ROME, 'day');
    expect(rowAccessibilityLabel(item, view!)).toBe('Saatsiz, Kolezyum turu, Aktivite');
  });
});

describe('neighboursOf / outOfOrderMessage', () => {
  const list = [timed('a', '09:00'), timed('b', '11:00'), timed('c', '13:00')];

  it('returns the rows around an id', () => {
    expect(neighboursOf(list, 'b')).toEqual({ afterItemId: 'a', beforeItemId: 'c' });
    expect(neighboursOf(list, 'a')).toEqual({ afterItemId: null, beforeItemId: 'b' });
    expect(neighboursOf(list, 'c')).toEqual({ afterItemId: 'b', beforeItemId: null });
  });

  it('names the timed row the item now contradicts', () => {
    const moved = [list[1]!, list[0]!, list[2]!];
    expect(outOfOrderMessage(moved, 'a')).toContain('saat 11:00 olan öğenin altına');
  });
});

describe('zoneLine', () => {
  it('is null when the device clock matches the day zone', () => {
    const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(zoneLine(deviceZone, '2026-05-01')).toBeNull();
  });

  it('names the day zone city when the clocks differ', () => {
    const line = zoneLine('Pacific/Kiritimati', '2026-05-01');
    expect(line).toMatch(/^Saatler Kiritimati saatiyle · cihazından .+ (ileri|geri)$/);
  });
});

describe('formatting', () => {
  it('formats durations in Turkish', () => {
    expect(formatDuration(45)).toBe('45 dk');
    expect(formatDuration(90)).toBe('1 sa 30 dk');
    expect(formatDuration(120)).toBe('2 sa');
    expect(speakDuration(75)).toBe('1 saat 15 dakika');
  });

  it('formats money with Turkish grouping and sums per currency only', () => {
    expect(formatMoney(125_000, 'EUR')).toBe('1.250,00 €');
    expect(formatMoney(500, 'JPY')).toBe('500 JPY');
    expect(
      costTotals([
        { cost_minor: 100_00, cost_currency: 'EUR' },
        { cost_minor: 30_000, cost_currency: 'TRY' },
        { cost_minor: 25_00, cost_currency: 'EUR' },
        { cost_minor: null, cost_currency: null },
      ]),
    ).toEqual(['125,00 €', '300,00 ₺']);
  });
});

describe('validateItemForm', () => {
  const context = { baseDate: '2026-05-01', zone: ROME };
  const base = (patch: Partial<ItemFormValues>): ItemFormValues => ({
    ...emptyFormValues('TRY'),
    title: 'Kolezyum turu',
    ...patch,
  });

  it('requires a title', () => {
    expect(validateItemForm(base({ title: '  ' }), context).errors.title).toBe(
      FORM_MESSAGES.titleRequired,
    );
  });

  it('masks time input to HH:mm', () => {
    expect(maskTime('0930')).toBe('09:30');
    expect(maskTime('9')).toBe('9');
    expect(maskTime('09:3a0')).toBe('09:30');
  });

  it('rejects times outside 00:00-23:59', () => {
    expect(validateItemForm(base({ start: '25:00' }), context).errors.start).toBe(
      FORM_MESSAGES.timeRange,
    );
    expect(validateItemForm(base({ start: '09:60' }), context).errors.start).toBe(
      FORM_MESSAGES.timeRange,
    );
  });

  it('does not allow an end without a start', () => {
    expect(validateItemForm(base({ end: '11:00' }), context).errors.end).toBe(
      FORM_MESSAGES.endNeedsStart,
    );
  });

  it('turns an end before the start into next-day (+1)', () => {
    const { input } = validateItemForm(base({ start: '23:00', end: '01:30' }), context);
    expect(input).toMatchObject({
      startLocal: '2026-05-01T23:00',
      endLocal: '2026-05-02T01:30',
    });
  });

  it('requires a currency with an amount and stores minor units', () => {
    expect(
      validateItemForm(base({ costAmount: '45', costCurrency: '' }), context).errors.currency,
    ).toBe(FORM_MESSAGES.currency);
    expect(
      validateItemForm(base({ costAmount: 'abc', costCurrency: 'EUR' }), context).errors.cost,
    ).toBe('Sadece rakam, nokta ve virgül yaz.');
    expect(
      validateItemForm(base({ costAmount: '45,50', costCurrency: 'EUR' }), context).input,
    ).toMatchObject({ costMinor: 4550, costCurrency: 'EUR' });
    expect(
      validateItemForm(base({ costAmount: '500', costCurrency: 'JPY' }), context).input,
    ).toMatchObject({ costMinor: 500, costCurrency: 'JPY' });
  });

  it('accepts only http(s) booking links', () => {
    expect(validateItemForm(base({ bookingUrl: 'ftp://x' }), context).errors.bookingUrl).toBe(
      FORM_MESSAGES.url,
    );
    expect(
      validateItemForm(base({ bookingUrl: 'https://example.com/r/1' }), context).errors,
    ).toEqual({});
  });

  it('ignores time fields in ideas and keeps duration', () => {
    const { input } = validateItemForm(base({ duration: '90' }), { baseDate: null, zone: ROME });
    expect(input?.startLocal).toBeUndefined();
    expect(input?.durationMinutes).toBe(90);
  });

  it('drops cost and booking for notes', () => {
    const { input } = validateItemForm(
      base({ kind: 'note', costAmount: '5', costCurrency: 'EUR', bookingRef: 'X1' }),
      context,
    );
    expect(input).toMatchObject({ costMinor: null, bookingRef: null });
  });
});
