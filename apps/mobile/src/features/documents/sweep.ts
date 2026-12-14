import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/features/data/write-queue';

import type { DocumentFileStore } from './file-store';
import { withDocumentLock } from './operations';
import {
  deleteDocumentRow,
  getAllDocumentFileNames,
  getDeletedDocuments,
  markDocumentsOfDeletedTrips,
  unlinkDocumentsOfDeletedRecords,
} from './repository';

/**
 * Brings files and rows back in step (ADR 0024 #6). Runs at startup and after data changes:
 *  1. documents of a trip that is gone are marked deleted; documents of an item or stay that a pull
 *     deleted become trip documents (the other device could not warn about files only this phone has);
 *  2. the file of every deleted document is removed, then its row;
 *  3. files without any row (a crash between copy and insert, or another account's leftovers) are removed.
 * A row whose file is missing is kept: the UI shows it as "Dosya bulunamadı" instead of dropping
 * the user's record silently.
 */
export function sweepDocuments(db: SQLiteDatabase, store: DocumentFileStore): Promise<void> {
  return withDocumentLock(async () => {
    const now = new Date().toISOString();
    await runInTransaction(db, async (tx) => {
      await markDocumentsOfDeletedTrips(tx, now);
      await unlinkDocumentsOfDeletedRecords(tx);
    });
    for (const doc of await getDeletedDocuments(db)) {
      store.remove(doc.file_name);
      await deleteDocumentRow(db, doc.id);
    }
    const known = await getAllDocumentFileNames(db);
    for (const fileName of store.list()) {
      if (!known.has(fileName)) store.remove(fileName);
    }
  });
}
