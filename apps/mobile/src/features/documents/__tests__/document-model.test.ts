import {
  documentSubtitle,
  keepActionLabel,
  keptToast,
  linkedDocumentsSentence,
  spokenDocument,
  storageCaption,
  tripDocumentsSentence,
  typeLabelOf,
  withDocumentsSentence,
} from '../document-model';
import type { DocumentRow } from '../types';

const doc: DocumentRow = {
  id: 'd1',
  trip_id: 't',
  item_id: null,
  stay_id: null,
  display_name: 'Bilet',
  file_name: 'd1.pdf',
  mime_type: 'application/pdf',
  size_bytes: Math.round(1.2 * 1024 * 1024),
  created_at: '2026-05-01T08:00:00.000Z',
  deleted_at: null,
};

describe('document model', () => {
  it('describes a document in one line', () => {
    expect(typeLabelOf('image/heic')).toBe('HEIC');
    expect(documentSubtitle(doc, null)).toBe('PDF · 1,2 MB · Bu seyahat');
    expect(documentSubtitle(doc, 'Uçuş TK1035')).toBe('PDF · 1,2 MB · Uçuş TK1035');
  });

  it('speaks the link and a missing file', () => {
    expect(spokenDocument(doc, 'Uçuş TK1035', false)).toBe(
      'Belge: Bilet. PDF, 1,2 MB. Uçuş TK1035 kaydına bağlı.',
    );
    expect(spokenDocument(doc, null, true)).toBe(
      'Belge: Bilet. PDF, 1,2 MB. Bu seyahate bağlı. Dosya bulunamadı.',
    );
  });

  it('shows the used space against the 50 MB cap', () => {
    expect(storageCaption({ count: 3, bytes: Math.round(12.4 * 1024 * 1024) })).toBe(
      '3 belge · 12,4 MB / 50 MB',
    );
  });

  it('adds the document sentence only when there are documents', () => {
    expect(linkedDocumentsSentence(0)).toBe('');
    expect(withDocumentsSentence('Silinir.', 0)).toBe('Silinir.');
    expect(withDocumentsSentence('Silinir.', 2)).toBe(
      'Silinir. Bağlı 2 belge de bu telefondan silinir.',
    );
    expect(tripDocumentsSentence(0)).toBe('');
    expect(tripDocumentsSentence(4)).toBe(' Seyahatteki 4 belge de bu telefondan silinir.');
  });

  it('names the keep action for what the record has', () => {
    expect(keepActionLabel(0, 0)).toBeNull();
    expect(keepActionLabel(2, 0)).toBe('Harcamaları koru ve sil');
    expect(keepActionLabel(0, 1)).toBe('Belgeleri koru ve sil');
    expect(keepActionLabel(2, 1)).toBe('Harcamaları ve belgeleri koru ve sil');
    expect(keptToast(0, 2)).toBe('Silindi. 2 belge korundu.');
    expect(keptToast(3, 1)).toBe('Silindi. 3 harcama ve 1 belge korundu.');
  });
});
