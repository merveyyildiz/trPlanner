import * as Sharing from 'expo-sharing';

import type { DocumentFileStore } from './file-store';
import type { DocumentRow } from './types';

export const OPEN_FAILED_MESSAGE = 'Belge açılamadı. Telefonda bu dosyayı açan bir uygulama yok.';

/**
 * Hands a stored file to the system's open/share chooser (PDFs, and images the in-app viewer
 * cannot show). Needs no network: the chooser lists the apps installed on the phone.
 */
export async function openDocumentExternally(
  store: DocumentFileStore,
  doc: DocumentRow,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error(OPEN_FAILED_MESSAGE);
  await Sharing.shareAsync(store.uriOf(doc.file_name), {
    mimeType: doc.mime_type,
    dialogTitle: doc.display_name,
  });
}
