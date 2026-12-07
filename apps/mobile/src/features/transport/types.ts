import { TransportWire, type TransportMode } from '@trplanner/shared';

// The local row is exactly the wire row; one schema validates pull pages and SQLite reads.
export const TransportRowSchema = TransportWire;
export type TransportDetail = TransportWire;
export type { TransportMode };
