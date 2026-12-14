import type { SQLiteDatabase } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';

import { emitDataChanged } from '@/features/data/data-events';
import { runInTransaction } from '@/features/data/write-queue';
import { getItemById } from '@/features/itinerary/repository';
import { getStayById } from '@/features/stays/repository';
import { ValidationError } from '@/features/trips/mutation-helpers';

import {
  checkFile,
  defaultDisplayName,
  generatedFileName,
  REJECTION_MESSAGES,
  SNIFF_BYTES,
  type FileCheck,
} from './document-rules';
import type { DocumentFileStore } from './file-store';
import {
  deleteDocumentRow,
  getTripDocumentUsage,
  getVisibleDocumentById,
  insertDocument,
  markDocumentDeleted,
  markDocumentsOfTargetDeleted,
  unlinkDocumentsOf,
  updateDocumentDetails,
} from './repository';
import { targetColumns, type DocumentRow, type DocumentTarget } from './types';

export { ValidationError };

export const DOCUMENT_MESSAGES = {
  targetNotFound: 'Bağlanacak kayıt bulunamadı.',
  otherTrip: 'Bağlanacak kayıt bu seyahate ait değil.',
  notFound: 'Belge bulunamadı.',
  tripNotFound: 'Bu seyahat bulunamadı.',
  nameRequired: 'Bir ad yaz.',
  nameTooLong: 'Ad en fazla 200 karakter olabilir.',
} as const;

/** What the system picker gave us. `size` and `mimeType` are claims; the file itself decides. */
export interface PickedFile {
  uri: string;
  name: string;
  mimeType?: string | null;
}

// The sweep must never see a copied file whose row is not written yet, and two writers on the
// same file set must not interleave. One chain for the whole app (there is one store).
let chain: Promise<unknown> = Promise.resolve();
export function withDocumentLock<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work, work);
  chain = next.catch(() => undefined);
  return next;
}

export type InspectResult = FileCheck & { sizeBytes: number };

/**
 * Checks a picked file before any copy: real type from its bytes, size, trip quota. The form only
 * opens for an accepted file; `addDocument` repeats this check as the authority.
 */
export async function inspectPickedFile(
  db: SQLiteDatabase,
  store: DocumentFileStore,
  tripId: string,
  picked: PickedFile,
): Promise<InspectResult> {
  const sizeBytes = store.sizeOfUri(picked.uri);
  const head =
    sizeBytes > 0
      ? await store.readHead(picked.uri, Math.min(sizeBytes, SNIFF_BYTES))
      : new Uint8Array();
  const usage = await getTripDocumentUsage(db, tripId);
  return {
    ...checkFile({
      fileName: picked.name,
      mimeType: picked.mimeType,
      sizeBytes,
      head,
      tripUsedBytes: usage.bytes,
    }),
    sizeBytes,
  };
}

function cleanName(value: string): string {
  const name = value.trim();
  if (name === '') throw new ValidationError(DOCUMENT_MESSAGES.nameRequired);
  if (name.length > 200) throw new ValidationError(DOCUMENT_MESSAGES.nameTooLong);
  return name;
}

async function requireTarget(
  tx: SQLiteDatabase,
  tripId: string,
  target: DocumentTarget,
): Promise<void> {
  const record =
    target.kind === 'item'
      ? await getItemById(tx, target.itemId)
      : await getStayById(tx, target.stayId);
  if (record === null) throw new ValidationError(DOCUMENT_MESSAGES.targetNotFound);
  if (record.trip_id !== tripId) throw new ValidationError(DOCUMENT_MESSAGES.otherTrip);
}

async function requireLiveTrip(tx: SQLiteDatabase, tripId: string): Promise<void> {
  const trip = await tx.getFirstAsync<{ id: string }>(
    'SELECT id FROM trips WHERE id = ? AND deleted_at IS NULL',
    tripId,
  );
  if (trip === null) throw new ValidationError(DOCUMENT_MESSAGES.tripNotFound);
}

export interface AddDocumentInput {
  tripId: string;
  file: PickedFile;
  /** Defaults to the file name without its extension. */
  displayName?: string;
  link?: DocumentTarget | null;
}

/**
 * Copies the file into the store, then writes the row. The row is written last, so a crash in
 * between leaves an unreferenced file that the sweep removes; a failed row write removes the file
 * here. The picker's temporary copy is discarded on success; after a failure it stays so the user can retry.
 */
export function addDocument(
  db: SQLiteDatabase,
  store: DocumentFileStore,
  input: AddDocumentInput,
): Promise<string> {
  return withDocumentLock(async () => {
    const displayName = cleanName(input.displayName ?? defaultDisplayName(input.file.name));
    const checked = await inspectPickedFile(db, store, input.tripId, input.file);
    if (!checked.ok) throw new ValidationError(checked.message);
    const link = input.link ?? null;

    const id = randomUUID();
    const fileName = generatedFileName(id, checked.type);
    try {
      await store.copyIn(input.file.uri, fileName);
      if (store.sizeOf(fileName) !== checked.sizeBytes) throw new Error('Short copy');
    } catch {
      store.remove(fileName);
      throw new ValidationError(REJECTION_MESSAGES.copy);
    }

    const now = new Date().toISOString();
    const row: DocumentRow = {
      id,
      trip_id: input.tripId,
      ...targetColumns(link),
      display_name: displayName,
      file_name: fileName,
      mime_type: checked.mimeType,
      size_bytes: checked.sizeBytes,
      created_at: now,
      deleted_at: null,
    };
    try {
      await runInTransaction(db, async (tx) => {
        await requireLiveTrip(tx, input.tripId);
        if (link !== null) await requireTarget(tx, input.tripId, link);
        await insertDocument(tx, row);
      });
    } catch (error) {
      store.remove(fileName);
      throw error;
    }
    // Only after success: a failed save keeps the form open, and "Tekrar dene" needs the file.
    store.discardTemporary(input.file.uri);
    emitDataChanged();
    return id;
  });
}

export interface UpdateDocumentInput {
  displayName: string;
  link: DocumentTarget | null;
}

export async function updateDocument(
  db: SQLiteDatabase,
  id: string,
  input: UpdateDocumentInput,
): Promise<void> {
  const displayName = cleanName(input.displayName);
  await runInTransaction(db, async (tx) => {
    const doc = await getVisibleDocumentById(tx, id);
    if (doc === null) throw new ValidationError(DOCUMENT_MESSAGES.notFound);
    if (input.link !== null) await requireTarget(tx, doc.trip_id, input.link);
    await updateDocumentDetails(tx, id, displayName, input.link);
  });
  emitDataChanged();
}

/** Hides the row at once, then removes the file and the row. A crash in between is finished by the sweep. */
export function deleteDocument(
  db: SQLiteDatabase,
  store: DocumentFileStore,
  id: string,
): Promise<void> {
  return withDocumentLock(async () => {
    const now = new Date().toISOString();
    const fileName = await runInTransaction(db, async (tx) => {
      const row = await tx.getFirstAsync<{ file_name: string }>(
        'SELECT file_name FROM documents WHERE id = ?',
        id,
      );
      if (row === null) return null;
      await markDocumentDeleted(tx, id, now);
      return row.file_name;
    });
    if (fileName !== null) {
      store.remove(fileName);
      await deleteDocumentRow(db, id);
    }
    emitDataChanged();
  });
}

/** Item/stay delete made here without "Belgeleri koru": the documents go with it, in the same transaction. */
export function deleteDocumentsOfTarget(
  tx: SQLiteDatabase,
  target: DocumentTarget,
  now: string,
): Promise<void> {
  return markDocumentsOfTargetDeleted(tx, target, now);
}

/** Item/stay delete with "Belgeleri koru": the documents become trip documents. Runs inside the caller's transaction. */
export function unlinkDocumentsOfTarget(tx: SQLiteDatabase, target: DocumentTarget): Promise<void> {
  return unlinkDocumentsOf(tx, target);
}
