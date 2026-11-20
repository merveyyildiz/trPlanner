import { ItineraryItemWire, type ItemKind } from '@trplanner/shared';

// The local row is exactly the wire row (ADR 0012): one schema validates both pull pages and
// SQLite reads, so the device and the server cannot drift apart.
export const ItineraryItemRowSchema = ItineraryItemWire;
export type ItineraryItem = ItineraryItemWire;
export type { ItemKind };
