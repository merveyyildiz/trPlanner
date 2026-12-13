import {
  dayContextLabel,
  formatEdited,
  mayNeedExpand,
  noteAccessibilityLabel,
  noteCounter,
  pinnedSourceLabel,
} from '../note-format';
import type { PinnedNote } from '../types';

const note = { id: 'n', trip_id: 't' } as PinnedNote['note'];

describe('formatEdited', () => {
  it('shows the instant in the given (device) zone, not UTC', () => {
    expect(formatEdited('2026-05-14T09:12:00.000Z', 'UTC')).toBe('Düzenlendi 14 May 09:12');
    expect(formatEdited('2026-05-14T09:12:00.000Z', 'Asia/Kathmandu')).toBe(
      'Düzenlendi 14 May 14:57',
    );
  });

  it('rolls over to the next calendar day in the device zone', () => {
    expect(formatEdited('2026-05-14T22:30:00.000Z', 'Pacific/Auckland')).toBe(
      'Düzenlendi 15 May 10:30',
    );
  });
});

describe('pinnedSourceLabel', () => {
  const numbers = new Map([['2026-05-14', 3]]);
  const pinned = (target: PinnedNote['target'], extra: Partial<PinnedNote> = {}): PinnedNote => ({
    note,
    target,
    title: null,
    date: null,
    ...extra,
  });

  it('names the level the note is attached to', () => {
    expect(pinnedSourceLabel(pinned({ kind: 'trip', tripId: 't' }), numbers)).toBe('Seyahat');
    expect(
      pinnedSourceLabel(pinned({ kind: 'day', dayId: 'd' }, { date: '2026-05-14' }), numbers),
    ).toBe('Gün 3');
    expect(
      pinnedSourceLabel(pinned({ kind: 'item', itemId: 'i' }, { title: 'TK1035' }), numbers),
    ).toBe('TK1035');
    expect(
      pinnedSourceLabel(pinned({ kind: 'stay', stayId: 's' }, { title: 'Hotel Astoria' }), numbers),
    ).toBe('Hotel Astoria');
  });

  it('falls back when the title or day is unknown', () => {
    expect(pinnedSourceLabel(pinned({ kind: 'item', itemId: 'i' }), numbers)).toBe('Öğe');
    expect(pinnedSourceLabel(pinned({ kind: 'day', dayId: 'd' }), numbers)).toBe('Gün');
  });
});

describe('small helpers', () => {
  it('only offers expansion for notes that can be cut off', () => {
    expect(mayNeedExpand('kısa')).toBe(false);
    expect(mayNeedExpand('a\nb\nc\nd\ne\nf\ng')).toBe(true);
    expect(mayNeedExpand('x'.repeat(400))).toBe(true);
  });

  it('shows the counter from 9 000 characters', () => {
    expect(noteCounter(8999, 10000)).toBeNull();
    expect(noteCounter(9000, 10000)).toBe('9.000 / 10.000');
  });

  it('speaks the whole body plus state', () => {
    expect(noteAccessibilityLabel('Merhaba', true, true)).toBe(
      'Merhaba. Sabitlenmiş. Henüz eşitlenmedi',
    );
    expect(noteAccessibilityLabel('Merhaba', false, false)).toBe('Merhaba');
  });

  it('builds the day context line', () => {
    expect(dayContextLabel(3, '2026-05-14')).toBe('Gün 3 · 14 May');
  });
});
