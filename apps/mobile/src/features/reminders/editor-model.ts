import { REMINDER_OFFSET_MAX } from '@trplanner/shared';

// Pure state of the reminder editor (spec S3): which chip is chosen and what a custom amount means.

export type OffsetUnit = 'dk' | 'saat' | 'gün';

export const UNIT_MINUTES: Record<OffsetUnit, number> = { dk: 1, saat: 60, gün: 1440 };
export const UNITS: readonly OffsetUnit[] = ['dk', 'saat', 'gün'];

/** The chips in order; `Özel süre` follows them. */
export const CHIP_OFFSETS: readonly number[] = [1440, 180, 60, 30, 0];

export function chipLabel(minutes: number): string {
  switch (minutes) {
    case 1440:
      return '1 gün';
    case 180:
      return '3 saat';
    case 60:
      return '1 saat';
    case 30:
      return '30 dk';
    default:
      return 'Tam saatinde';
  }
}

export type EditorChoice = { kind: 'chip'; minutes: number } | { kind: 'custom' };

export interface EditorState {
  choice: EditorChoice;
  amount: string;
  unit: OffsetUnit;
}

/** The largest unit that divides the offset evenly: 135 -> `135 dk`, 2880 -> `2 gün`. */
export function amountAndUnit(minutes: number): { amount: string; unit: OffsetUnit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: String(minutes / 1440), unit: 'gün' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: String(minutes / 60), unit: 'saat' };
  return { amount: String(minutes), unit: 'dk' };
}

export function initialEditorState(offset: number | null): EditorState {
  if (offset === null) {
    // A new reminder opens from `Özel hatırlatma…`: custom is selected, nothing is pre-filled.
    return { choice: { kind: 'custom' }, amount: '', unit: 'saat' };
  }
  if (CHIP_OFFSETS.includes(offset)) {
    return { choice: { kind: 'chip', minutes: offset }, amount: '', unit: 'saat' };
  }
  return { choice: { kind: 'custom' }, ...amountAndUnit(offset) };
}

export type ParsedOffset = { ok: true; minutes: number } | { ok: false };

/** Whole numbers only, 0 min to 7 days; "1,5 saat" is not accepted (use 90 dk). */
export function parseCustomOffset(amount: string, unit: OffsetUnit): ParsedOffset {
  if (!/^\d{1,5}$/.test(amount)) return { ok: false };
  const minutes = Number(amount) * UNIT_MINUTES[unit];
  return minutes <= REMINDER_OFFSET_MAX ? { ok: true, minutes } : { ok: false };
}

export function offsetOf(state: EditorState): ParsedOffset {
  return state.choice.kind === 'chip'
    ? { ok: true, minutes: state.choice.minutes }
    : parseCustomOffset(state.amount, state.unit);
}
