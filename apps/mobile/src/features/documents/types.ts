/** A document row (SQLite `documents`, local-only; ADR 0024). */
export interface DocumentRow {
  id: string;
  trip_id: string;
  item_id: string | null;
  stay_id: string | null;
  display_name: string;
  file_name: string;
  mime_type: DocumentMime;
  size_bytes: number;
  created_at: string;
  deleted_at: string | null;
}

export const DOCUMENT_TYPES = ['pdf', 'jpeg', 'png', 'heic'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export type DocumentMime = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/heic';

/** What a document can be linked to besides the trip itself. */
export type DocumentTarget = { kind: 'item'; itemId: string } | { kind: 'stay'; stayId: string };

export function documentTargetOf(
  doc: Pick<DocumentRow, 'item_id' | 'stay_id'>,
): DocumentTarget | null {
  if (doc.item_id !== null) return { kind: 'item', itemId: doc.item_id };
  if (doc.stay_id !== null) return { kind: 'stay', stayId: doc.stay_id };
  return null;
}

export function documentTargetKey(target: DocumentTarget | null): string {
  if (target === null) return 'trip';
  return target.kind === 'item' ? `item:${target.itemId}` : `stay:${target.stayId}`;
}

export function targetColumns(target: DocumentTarget | null): {
  item_id: string | null;
  stay_id: string | null;
} {
  if (target === null) return { item_id: null, stay_id: null };
  return target.kind === 'item'
    ? { item_id: target.itemId, stay_id: null }
    : { item_id: null, stay_id: target.stayId };
}
