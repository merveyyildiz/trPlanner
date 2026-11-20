import { generateKeyBetween } from 'fractional-indexing';

/** A sort_key that orders after `lastKey` (or a first key when the list is empty). */
export function sortKeyAfter(lastKey: string | null): string {
  return generateKeyBetween(lastKey, null);
}

/**
 * A sort_key between two neighbours; null means "no neighbour on that side". Total: when the
 * neighbours are equal or inverted (equal keys happen when two offline devices append to the same
 * day) there is no key strictly between them, so it returns a key strictly greater than `a`.
 * Ties between equal keys are broken by id everywhere.
 */
export function sortKeyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) {
    return generateKeyBetween(a, null);
  }
  return generateKeyBetween(a, b);
}
