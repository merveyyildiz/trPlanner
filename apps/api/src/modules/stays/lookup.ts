import type { Db } from '../../db/types.js';
import type { StayRow } from '../../db/schema.js';
import * as repo from './repository.js';

// Read-only entry point other modules (notes) use to check their parent stay, so they never query
// the stays table themselves. Includes tombstones and is scoped by userId.

export function findStay(db: Db, userId: string, stayId: string): Promise<StayRow | undefined> {
  return repo.findStayById(db, userId, stayId);
}
