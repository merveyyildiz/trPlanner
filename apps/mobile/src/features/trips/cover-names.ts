// A trip's cover picture lives on this phone only, in `<document directory>/covers/`. The file name
// carries the trip id and a timestamp: a new picture gets a new name, so Image never shows a
// cached copy of the old one.

export const MAX_COVER_BYTES = 10 * 1024 * 1024;

const COVER_NAME = /^(.+)-(\d+)\.(jpg|jpeg|png|webp|heic|heif)$/;

export function coverExtension(fileName: string, mimeType: string | null): string {
  const fromName = /\.([A-Za-z0-9]+)$/.exec(fileName)?.[1]?.toLowerCase();
  if (fromName !== undefined && /^(jpg|jpeg|png|webp|heic|heif)$/.test(fromName)) return fromName;
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

export function coverFileName(tripId: string, stamp: number, extension: string): string {
  return `${tripId}-${stamp}.${extension}`;
}

/** Trip id and stamp of a cover file name, or null for any other file. */
export function parseCoverFileName(name: string): { tripId: string; stamp: number } | null {
  const match = COVER_NAME.exec(name);
  if (match === null) return null;
  return { tripId: match[1] ?? '', stamp: Number(match[2]) };
}

export function isImageMime(mimeType: string | null): boolean {
  return mimeType !== null && mimeType.startsWith('image/');
}
