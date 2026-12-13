import {
  reminderFireAt,
  resolveReminderEvent,
  suggestedReminderOffset,
  type ReminderAnchor,
  type ResolvedReminderEvent,
} from '@trplanner/shared';

import type { ItineraryItem } from '@/features/itinerary/types';
import type { Stay } from '@/features/stays/types';

import { formatOffsetAmount } from './offset-format';
import type { ReminderTarget } from './types';

/**
 * What a reminder section is about: an item (a transport leg is an item with a transport mode) or a
 * stay. Everything the section shows is derived from this record, never from a parallel copy.
 */
export type ReminderSubject =
  | { type: 'item'; item: ItineraryItem; transportMode: string | null }
  | { type: 'stay'; stay: Stay };

export type SubjectNoun = 'flight' | 'transport' | 'item' | 'stay';

/** The offsets of the inline preset panel (spec S2), in minutes. The suggested one is moved first. */
export const PRESET_OFFSETS: readonly number[] = [1440, 180, 60, 30];

export function subjectTarget(subject: ReminderSubject): ReminderTarget {
  return subject.type === 'item'
    ? { kind: 'item', itemId: subject.item.id }
    : { kind: 'stay', stayId: subject.stay.id };
}

export function subjectAnchors(subject: ReminderSubject): readonly ReminderAnchor[] {
  return subject.type === 'item' ? ['start'] : ['check_in', 'check_out'];
}

export function subjectNoun(subject: ReminderSubject): SubjectNoun {
  if (subject.type === 'stay') return 'stay';
  if (subject.transportMode === null) return 'item';
  return subject.transportMode === 'flight' ? 'flight' : 'transport';
}

export function resolveSubject(
  subject: ReminderSubject,
  anchor: ReminderAnchor,
): ResolvedReminderEvent {
  return subject.type === 'item'
    ? resolveReminderEvent({ type: 'item', item: subject.item }, anchor)
    : resolveReminderEvent({ type: 'stay', stay: subject.stay }, anchor);
}

/** The preset the panel and the editor mark `Önerilen` (ADR 0022): a fixed table, nothing learned. */
export function suggestedOffsetFor(subject: ReminderSubject, anchor: ReminderAnchor): number {
  if (subject.type === 'stay') {
    return suggestedReminderOffset({
      type: 'stay',
      anchor: anchor === 'check_out' ? 'check_out' : 'check_in',
    });
  }
  return suggestedReminderOffset({
    type: 'item',
    kind: subject.transportMode === null ? subject.item.kind : 'transport',
    transportMode: subject.transportMode,
  });
}

/** Presets in display order: the suggested one first, the rest as listed. */
export function presetOrder(suggested: number): number[] {
  return PRESET_OFFSETS.includes(suggested)
    ? [suggested, ...PRESET_OFFSETS.filter((offset) => offset !== suggested)]
    : [...PRESET_OFFSETS];
}

/** The anchor a stay panel starts on: the first one with a time that is still ahead. */
export function defaultStayAnchor(subject: ReminderSubject, nowMs: number): ReminderAnchor {
  if (subject.type !== 'stay') return 'start';
  const timed = (['check_in', 'check_out'] as const).flatMap((anchor) => {
    const resolved = resolveSubject(subject, anchor);
    return resolved.ok ? [{ anchor, atMs: Date.parse(reminderFireAt(resolved.event, 0)) }] : [];
  });
  return (timed.find((entry) => entry.atMs > nowMs) ?? timed[0])?.anchor ?? 'check_in';
}

export interface ToastSuggestion {
  anchor: ReminderAnchor;
  offsetMinutes: number;
  /** `Kalkıştan 3 saat önce hatırlat`. */
  label: string;
  noun: SubjectNoun;
}

/**
 * The one-tap reminder offered by the save toast of a NEW timed transport or stay (spec F8). Plain
 * items never get one, and a suggestion whose fire time has already passed is not offered.
 */
export function toastSuggestionFor(subject: ReminderSubject, now: Date): ToastSuggestion | null {
  if (subject.type === 'item' && subject.transportMode === null) return null;
  const anchors: readonly ReminderAnchor[] =
    subject.type === 'item' ? ['start'] : ['check_in', 'check_out'];
  // A stay prefers its check-in; only a check-out time falls back to the check-out suggestion.
  const anchor = anchors.find((candidate) => resolveSubject(subject, candidate).ok);
  if (anchor === undefined) return null;
  const resolved = resolveSubject(subject, anchor);
  if (!resolved.ok) return null;
  const offsetMinutes = suggestedOffsetFor(subject, anchor);
  if (Date.parse(reminderFireAt(resolved.event, offsetMinutes)) <= now.getTime()) return null;
  const from =
    subject.type === 'item' ? 'Kalkıştan' : anchor === 'check_in' ? 'Girişten' : 'Çıkıştan';
  return {
    anchor,
    offsetMinutes,
    label: `${from} ${formatOffsetAmount(offsetMinutes)} önce hatırlat`,
    noun: subjectNoun(subject),
  };
}
