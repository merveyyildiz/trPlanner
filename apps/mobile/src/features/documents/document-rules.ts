import type { DocumentMime, DocumentType } from './types';

// ADR 0024. Pure rules: no file system, no React. The caller reads the first bytes of the file.

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TRIP_BYTES = 50 * 1024 * 1024;
/** From this much used space the tab warns that the trip is almost full. */
export const WARN_TRIP_BYTES = 45 * 1024 * 1024;
/** How many leading bytes `sniffType` needs (a PDF header may follow up to 1024 bytes of junk). */
export const SNIFF_BYTES = 1024;

export const MIME_BY_TYPE: Record<DocumentType, DocumentMime> = {
  pdf: 'application/pdf',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
};

export const EXTENSION_BY_TYPE: Record<DocumentType, string> = {
  pdf: 'pdf',
  jpeg: 'jpg',
  png: 'png',
  heic: 'heic',
};

export const TYPE_LABEL: Record<DocumentType, string> = {
  pdf: 'PDF',
  jpeg: 'JPEG',
  png: 'PNG',
  heic: 'HEIC',
};

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < start + length && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

/** The real type, from the file's own bytes. `null` = not one of the four allowed types. */
export function sniffType(head: Uint8Array): DocumentType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (
    head.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => head[i] === byte)
  ) {
    return 'png';
  }
  if (head.length >= 12 && ascii(head, 4, 4) === 'ftyp' && HEIC_BRANDS.has(ascii(head, 8, 4))) {
    return 'heic';
  }
  if (ascii(head, 0, Math.min(head.length, SNIFF_BYTES)).includes('%PDF-')) return 'pdf';
  return null;
}

const TYPE_BY_MIME: Record<string, DocumentType> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/heic-sequence': 'heic',
  'image/heif-sequence': 'heic',
};

const TYPE_BY_EXTENSION: Record<string, DocumentType> = {
  pdf: 'pdf',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  heic: 'heic',
  heif: 'heic',
};

/** The type the picker/file name claims. MIME wins, the extension fills in when MIME is generic. */
export function declaredType(
  mimeType: string | null | undefined,
  fileName: string,
): DocumentType | null {
  const mime = (mimeType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  const fromMime = TYPE_BY_MIME[mime];
  if (fromMime !== undefined) return fromMime;
  const dot = fileName.lastIndexOf('.');
  const extension = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  return TYPE_BY_EXTENSION[extension] ?? null;
}

export type RejectionReason = 'empty' | 'type' | 'spoofed' | 'size' | 'quota';

export const REJECTION_MESSAGES = {
  empty: 'Dosya boş.',
  type: 'Bu dosya türü desteklenmiyor. PDF, JPEG, PNG veya HEIC seç.',
  spoofed: 'Bu dosya, uzantısının gösterdiği türde değil. Başka bir dosya seç.',
  quota: 'Bu seyahatin belge alanı dolu (50 MB). Önce bir belge sil.',
  copy: 'Dosya kaydedilemedi. Telefonda boş yer olduğundan emin ol ve tekrar dene.',
} as const;

export function sizeMessage(sizeBytes: number): string {
  return `Dosya çok büyük (${formatFileSize(sizeBytes)}). En fazla 10 MB olabilir.`;
}

export interface FileFacts {
  fileName: string;
  mimeType: string | null | undefined;
  sizeBytes: number;
  head: Uint8Array;
  /** Bytes of the trip's other live documents. */
  tripUsedBytes: number;
}

export type FileCheck =
  | { ok: true; type: DocumentType; mimeType: DocumentMime; extension: string }
  | { ok: false; reason: RejectionReason; message: string };

function reject(reason: RejectionReason, message: string): FileCheck {
  return { ok: false, reason, message };
}

/** Order matches the UX copy table: empty, type, spoofed, size, quota. */
export function checkFile(facts: FileFacts): FileCheck {
  if (facts.sizeBytes <= 0) return reject('empty', REJECTION_MESSAGES.empty);
  const claimed = declaredType(facts.mimeType, facts.fileName);
  // ADR 0024 #3: the claimed type (MIME or extension) AND the bytes must agree.
  if (claimed === null) return reject('type', REJECTION_MESSAGES.type);
  const actual = sniffType(facts.head);
  if (actual === null) {
    // A claimed allowed type whose bytes say otherwise is a disguised file, not just "unsupported".
    return reject('spoofed', REJECTION_MESSAGES.spoofed);
  }
  if (claimed !== actual) return reject('spoofed', REJECTION_MESSAGES.spoofed);
  if (facts.sizeBytes > MAX_FILE_BYTES) return reject('size', sizeMessage(facts.sizeBytes));
  if (facts.tripUsedBytes + facts.sizeBytes > MAX_TRIP_BYTES) {
    return reject('quota', REJECTION_MESSAGES.quota);
  }
  return {
    ok: true,
    type: actual,
    mimeType: MIME_BY_TYPE[actual],
    extension: EXTENSION_BY_TYPE[actual],
  };
}

/** `Bilet.final.PDF` -> `Bilet.final`; falls back to the whole name, then to `Belge`. */
export function defaultDisplayName(fileName: string): string {
  const trimmed = fileName.trim();
  const dot = trimmed.lastIndexOf('.');
  const base = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  const name = base.trim().slice(0, 200);
  return name === '' ? 'Belge' : name;
}

/** `340 KB`, `1,2 MB` (Turkish decimal comma, one decimal). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return `${String(mb).replace('.', ',')} MB`;
}

export function isImageType(mime: DocumentMime): boolean {
  return mime !== 'application/pdf';
}

export function generatedFileName(id: string, type: DocumentType): string {
  return `${id}.${EXTENSION_BY_TYPE[type]}`;
}
