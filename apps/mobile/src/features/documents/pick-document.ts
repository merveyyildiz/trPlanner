import * as DocumentPicker from 'expo-document-picker';

import type { PickedFile } from './operations';

/**
 * The system file picker, restricted to PDFs and images. `copyToCacheDirectory` gives the app a
 * readable copy even for cloud-provider files; it is discarded after the document is saved or the
 * form is dismissed. A cancelled picker returns null.
 */
export async function pickDocument(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return null;
  return { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? null };
}
