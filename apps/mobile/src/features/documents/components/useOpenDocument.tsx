import { useCallback, useState, type ReactNode } from 'react';

import { useDb } from '@/features/data/DatabaseProvider';
import { Dialog, useToast } from '@/ui';

import { useDocumentStore } from '../DocumentStoreProvider';
import { isImageType } from '../document-rules';
import { OPEN_FAILED_MESSAGE, openDocumentExternally } from '../open-document';
import { deleteDocument } from '../operations';
import type { DocumentRow } from '../types';
import { ImageViewer } from './ImageViewer';

/**
 * Opening a document (UX spec F3): an image in the in-app viewer, a PDF in the system chooser,
 * a document whose file is gone in a dialog that offers to remove it. `overlays` must be rendered
 * by the caller next to its list.
 */
export function useOpenDocument(): {
  open: (document: DocumentRow) => void;
  isMissing: (document: DocumentRow) => boolean;
  overlays: ReactNode;
} {
  const db = useDb();
  const store = useDocumentStore();
  const toast = useToast();
  const [viewing, setViewing] = useState<DocumentRow | null>(null);
  const [missing, setMissing] = useState<DocumentRow | null>(null);

  const isMissing = useCallback(
    (document: DocumentRow): boolean => !store.exists(document.file_name),
    [store],
  );

  const openExternally = useCallback(
    async (document: DocumentRow): Promise<void> => {
      try {
        await openDocumentExternally(store, document);
      } catch {
        toast.show({ message: OPEN_FAILED_MESSAGE });
      }
    },
    [store, toast],
  );

  const open = useCallback(
    (document: DocumentRow): void => {
      if (isMissing(document)) {
        setMissing(document);
      } else if (isImageType(document.mime_type)) {
        setViewing(document);
      } else {
        void openExternally(document);
      }
    },
    [isMissing, openExternally],
  );

  const removeMissing = async (): Promise<void> => {
    const target = missing;
    setMissing(null);
    if (target === null) return;
    try {
      await deleteDocument(db, store, target.id);
      toast.show({ message: 'Belge kaldırıldı' });
    } catch {
      toast.show({ message: 'Kaldırılamadı. Tekrar dene.' });
    }
  };

  const overlays = (
    <>
      {viewing === null ? null : (
        <ImageViewer
          key={viewing.id}
          visible
          title={viewing.display_name}
          uri={store.uriOf(viewing.file_name)}
          onClose={() => setViewing(null)}
          onOpenExternally={() => void openExternally(viewing)}
        />
      )}
      <Dialog
        visible={missing !== null}
        title="Dosya bulunamadı"
        message="Bu belgenin dosyası telefonda yok. Kaydı kaldırabilirsin."
        onRequestClose={() => setMissing(null)}
        actions={[
          { label: 'Kaldır', tone: 'danger', onPress: () => void removeMissing() },
          { label: 'Vazgeç', onPress: () => setMissing(null) },
        ]}
      />
    </>
  );

  return { open, isMissing, overlays };
}
