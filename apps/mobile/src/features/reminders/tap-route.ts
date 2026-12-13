import type { SQLiteDatabase } from 'expo-sqlite';

import { getItemById } from '@/features/itinerary/repository';
import { getStayById } from '@/features/stays/repository';
import { getDayByTripAndDate, getTripById, getTripDayById } from '@/features/trips/trip-repository';

import { getReminderAnchor } from './repository';

// Where a tap on a reminder notification goes (screen spec S6). The route is resolved from SQLite at
// tap time, never from the payload, because the item may have moved since the notification was set.

export interface ReminderTapData {
  reminderId: string;
  tripId: string;
  target: 'item' | 'stay';
  targetId: string;
}

export const TAP_MESSAGES = {
  targetGone: 'Bu hatırlatmanın kaydı silinmiş.',
  tripGone: 'Bu seyahat bulunamadı.',
} as const;

export type TapDestination =
  | { kind: 'open'; href: string; message: null }
  | { kind: 'fallback'; href: string; message: string | null };

/** Narrows the untyped notification `data`; anything that is not a v1 reminder payload is null. */
export function parseReminderTapData(data: unknown): ReminderTapData | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  const { v, kind, reminderId, tripId, target, targetId } = record;
  if (v !== 1 || kind !== 'reminder') return null;
  if (typeof reminderId !== 'string' || typeof tripId !== 'string') return null;
  if (typeof targetId !== 'string' || (target !== 'item' && target !== 'stay')) return null;
  return { reminderId, tripId, target, targetId };
}

const open = (href: string): TapDestination => ({ kind: 'open', href, message: null });
const openParam = (kind: 'item' | 'stay', id: string): string =>
  `?open=${encodeURIComponent(`${kind}:${id}`)}`;

/**
 * Null means "ignore the tap" (not a reminder payload). A trip that is not in this account's data
 * (deleted, or a notification left by another account) goes to the trips list with a message.
 */
export async function resolveReminderTap(
  db: SQLiteDatabase,
  data: unknown,
): Promise<TapDestination | null> {
  const tap = parseReminderTapData(data);
  if (tap === null) return null;

  const trip = await getTripById(db, tap.tripId);
  if (trip === null) {
    return { kind: 'fallback', href: '/trips', message: TAP_MESSAGES.tripGone };
  }
  const overview = `/trips/${trip.id}/overview`;
  const goneFallback: TapDestination = {
    kind: 'fallback',
    href: overview,
    message: TAP_MESSAGES.targetGone,
  };

  if (tap.target === 'item') {
    const item = await getItemById(db, tap.targetId);
    if (item === null || item.trip_id !== trip.id) return goneFallback;
    const day = item.day_id === null ? null : await getTripDayById(db, item.day_id);
    if (day === null) {
      // Moved to Fikirler since the notification was scheduled.
      return open(`/trips/${trip.id}/days/ideas${openParam('item', item.id)}`);
    }
    return open(`/trips/${trip.id}/days/${day.id}${openParam('item', item.id)}`);
  }

  const stay = await getStayById(db, tap.targetId);
  if (stay === null || stay.trip_id !== trip.id) return goneFallback;
  // The reminder row tells check-in from check-out; a deleted one falls back to check-in.
  const anchor = await getReminderAnchor(db, tap.reminderId);
  const date = anchor === 'check_out' ? stay.check_out_date : stay.check_in_date;
  const day = await getDayByTripAndDate(db, trip.id, date);
  if (day === null) return { kind: 'fallback', href: overview, message: null };
  return open(`/trips/${trip.id}/days/${day.id}${openParam('stay', stay.id)}`);
}

/**
 * Suppresses the same tap arriving twice (the cold-start "last response" and the warm listener can
 * both report the tap that launched the app). Taps are keyed by request id within a short window.
 */
export function createTapDeduper(windowMs = 5_000): (requestId: string, nowMs: number) => boolean {
  const seen = new Map<string, number>();
  return (requestId, nowMs) => {
    for (const [id, at] of seen) {
      if (nowMs - at > windowMs) seen.delete(id);
    }
    if (seen.has(requestId)) return false;
    seen.set(requestId, nowMs);
    return true;
  };
}
