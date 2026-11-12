import { generateKeyBetween } from 'fractional-indexing';

/** A sort_key that orders after `lastKey` (or a first key when the list is empty). */
export function sortKeyAfter(lastKey: string | null): string {
  return generateKeyBetween(lastKey, null);
}
