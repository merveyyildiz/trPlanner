import { StayWire } from '@trplanner/shared';

// The local row is exactly the wire row (same approach as itinerary items): one schema validates
// pull pages and SQLite reads.
export const StayRowSchema = StayWire;
export type Stay = StayWire;
