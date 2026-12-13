import type { IsoInstant } from '../branded-types.js';
import type { ReminderContent } from './types.js';

/**
 * FNV-1a 32-bit over UTF-16 code units, as 8 lowercase hex digits. Not security-relevant: it only
 * has to change when the notification text changes. UTF-16 units (not UTF-8 bytes) keep it free of
 * TextEncoder, which not every JS runtime we target provides.
 */
export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// Unit separator: cannot appear in the typed title/body, so ("ab","c") and ("a","bc") differ.
const FIELD_SEPARATOR = '\u001f';

/**
 * Deterministic notification identifier (ADR 0021): the same reminder, fire minute and text always
 * give the same key on every run and device; a moved event, a changed offset or a renamed item gives
 * a new key, so the OS copy is replaced instead of going stale.
 */
export function reminderKey(
  reminderId: string,
  fireAt: IsoInstant,
  content: ReminderContent,
): string {
  const epochMinutes = Math.floor(Date.parse(fireAt) / 60_000);
  const fingerprint = fnv1a32(`${content.title}${FIELD_SEPARATOR}${content.body}`);
  return `rem:${reminderId}:${epochMinutes}:${fingerprint}`;
}
