import { formatFileSize, MAX_TRIP_BYTES, TYPE_LABEL } from './document-rules';
import type { TripDocumentUsage } from './repository';
import type { DocumentMime, DocumentRow, DocumentType } from './types';

// Presentation helpers (UX spec documents.md). Pure: no React, no file system.

const TYPE_BY_MIME: Record<DocumentMime, DocumentType> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/heic': 'heic',
};

export function typeLabelOf(mime: DocumentMime): string {
  return TYPE_LABEL[TYPE_BY_MIME[mime]];
}

/** The link as the user knows it: the record's title, or `Bu seyahat` for a trip document. */
export function linkLabel(linkTitle: string | null): string {
  return linkTitle ?? 'Bu seyahat';
}

/** `PDF · 1,2 MB · Uçuş TK1035`. */
export function documentSubtitle(doc: DocumentRow, linkTitle: string | null): string {
  return [typeLabelOf(doc.mime_type), formatFileSize(doc.size_bytes), linkLabel(linkTitle)].join(
    ' · ',
  );
}

export function spokenDocument(
  doc: DocumentRow,
  linkTitle: string | null,
  missing: boolean,
): string {
  const link = linkTitle === null ? 'Bu seyahate bağlı' : `${linkTitle} kaydına bağlı`;
  const base = `Belge: ${doc.display_name}. ${typeLabelOf(doc.mime_type)}, ${formatFileSize(doc.size_bytes)}. ${link}.`;
  return missing ? `${base} Dosya bulunamadı.` : base;
}

/** `3 belge · 12,4 MB / 50 MB`. */
export function storageCaption(usage: TripDocumentUsage): string {
  return `${usage.count} belge · ${formatFileSize(usage.bytes)} / ${formatFileSize(MAX_TRIP_BYTES)}`;
}

/** Shown in delete dialogs of a record that has documents. */
export function linkedDocumentsSentence(count: number): string {
  return count > 0 ? `Bağlı ${count} belge de bu telefondan silinir.` : '';
}

export function withDocumentsSentence(message: string, count: number): string {
  const sentence = linkedDocumentsSentence(count);
  return sentence === '' ? message : `${message} ${sentence}`;
}

/** The keep action of an item/stay delete dialog, named for what the record has. */
export function keepActionLabel(expenses: number, documents: number): string | null {
  if (expenses > 0 && documents > 0) return 'Harcamaları ve belgeleri koru ve sil';
  if (documents > 0) return 'Belgeleri koru ve sil';
  if (expenses > 0) return 'Harcamaları koru ve sil';
  return null;
}

export function keptToast(expenses: number, documents: number): string {
  const parts: string[] = [];
  if (expenses > 0) parts.push(`${expenses} harcama`);
  if (documents > 0) parts.push(`${documents} belge`);
  return `Silindi. ${parts.join(' ve ')} korundu.`;
}

export function tripDocumentsSentence(count: number): string {
  return count > 0 ? ` Seyahatteki ${count} belge de bu telefondan silinir.` : '';
}
