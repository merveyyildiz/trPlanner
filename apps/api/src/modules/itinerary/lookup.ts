import type { Db } from '../../db/types.js';
import type { ItineraryItemRow } from '../../db/schema.js';
import * as repo from './repository.js';

// Read-only entry point other modules (transport) use to check their parent item, so they never
// query the itinerary tables themselves. Includes tombstones and is scoped by userId.

export function findItem(
  db: Db,
  userId: string,
  itemId: string,
): Promise<ItineraryItemRow | undefined> {
  return repo.findItemById(db, userId, itemId);
}
