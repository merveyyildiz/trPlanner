import { useCallback, useRef, useState } from 'react';

import { useDb } from '@/features/data/DatabaseProvider';

import { useDocumentStore } from './DocumentStoreProvider';
import type { DocumentType } from './types';
import { inspectPickedFile, type PickedFile } from './operations';
import { pickDocument } from './pick-document';
import type { DocumentTarget } from './types';

/** A picked file that passed the checks and waits for its name and link. */
export interface PendingDocument {
  file: PickedFile;
  sizeBytes: number;
  type: DocumentType;
  link: DocumentTarget | null;
}

export interface AddDocumentFlow {
  /** Opens the system picker; a rejected file sets `rejection`, an accepted one sets `pending`. */
  start: (link: DocumentTarget | null) => Promise<void>;
  pending: PendingDocument | null;
  rejection: string | null;
  busy: boolean;
  /** Drops the pending file (form closed) and its temporary copy. */
  clearPending: () => void;
  clearRejection: () => void;
}

/** Pick, check, then hand over to the form (UX spec F1, F2). Shared by the tab and the sheet sections. */
export function useAddDocument(tripId: string): AddDocumentFlow {
  const db = useDb();
  const store = useDocumentStore();
  const [pending, setPending] = useState<PendingDocument | null>(null);
  const [rejection, setRejection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<PendingDocument | null>(null);

  const setBoth = useCallback((next: PendingDocument | null) => {
    pendingRef.current = next;
    setPending(next);
  }, []);

  const start = useCallback(
    async (link: DocumentTarget | null): Promise<void> => {
      setRejection(null);
      setBusy(true);
      try {
        const file = await pickDocument();
        if (file === null) return;
        const checked = await inspectPickedFile(db, store, tripId, file);
        if (!checked.ok) {
          store.discardTemporary(file.uri);
          setRejection(checked.message);
          return;
        }
        setBoth({ file, sizeBytes: checked.sizeBytes, type: checked.type, link });
      } catch {
        setRejection('Dosya seçilemedi. Tekrar dene.');
      } finally {
        setBusy(false);
      }
    },
    [db, store, tripId, setBoth],
  );

  const clearPending = useCallback(() => {
    const current = pendingRef.current;
    if (current !== null) store.discardTemporary(current.file.uri);
    setBoth(null);
  }, [store, setBoth]);

  return {
    start,
    pending,
    rejection,
    busy,
    clearPending,
    clearRejection: () => setRejection(null),
  };
}
