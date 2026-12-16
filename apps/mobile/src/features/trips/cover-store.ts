import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';

import { emitDataChanged } from '@/features/data/data-events';

import {
  coverExtension,
  coverFileName,
  isImageMime,
  MAX_COVER_BYTES,
  parseCoverFileName,
} from './cover-names';

// The thin file-system layer for trip covers (device only, like documents: ADR 0024). Jest does
// not exercise it; the naming rules it relies on are tested in cover-names.

export type PickedCover = { uri: string; name: string; mimeType: string | null };
export type CoverPickResult =
  | { kind: 'picked'; cover: PickedCover }
  | { kind: 'cancelled' }
  | { kind: 'rejected'; reason: 'not-image' | 'too-large' };

function coversDirectory(): Directory {
  const directory = new Directory(Paths.document, 'covers');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

function coverFiles(): { file: File; tripId: string; stamp: number }[] {
  if (Platform.OS === 'web') return [];
  return coversDirectory()
    .list()
    .flatMap((entry) => {
      if (!(entry instanceof File)) return [];
      const parsed = parseCoverFileName(entry.name);
      return parsed === null ? [] : [{ file: entry, ...parsed }];
    });
}

/** `file://` uri of the newest cover per trip. */
export function listCovers(): Record<string, string> {
  try {
    return newestCovers();
  } catch {
    // No readable covers folder (first start, tests): every trip falls back to the default picture.
    return {};
  }
}

function newestCovers(): Record<string, string> {
  const newest = new Map<string, { uri: string; stamp: number }>();
  for (const { file, tripId, stamp } of coverFiles()) {
    const known = newest.get(tripId);
    if (known === undefined || stamp > known.stamp) newest.set(tripId, { uri: file.uri, stamp });
  }
  return Object.fromEntries([...newest].map(([tripId, { uri }]) => [tripId, uri]));
}

export async function pickCover(): Promise<CoverPickResult> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'image/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return { kind: 'cancelled' };
  const cover = { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? null };
  if (!isImageMime(cover.mimeType)) {
    discard(cover.uri);
    return { kind: 'rejected', reason: 'not-image' };
  }
  if (new File(cover.uri).size > MAX_COVER_BYTES) {
    discard(cover.uri);
    return { kind: 'rejected', reason: 'too-large' };
  }
  return { kind: 'picked', cover };
}

function discard(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // A leftover cache file is cleared by the OS.
  }
}

/** Copies the picked picture in as the trip's cover and drops the previous one. */
export async function saveCover(tripId: string, picked: PickedCover): Promise<void> {
  if (Platform.OS === 'web') return;
  const name = coverFileName(tripId, Date.now(), coverExtension(picked.name, picked.mimeType));
  await new File(picked.uri).copy(new File(coversDirectory(), name));
  discard(picked.uri);
  removeCoverFiles(tripId, name);
  emitDataChanged();
}

function removeCoverFiles(tripId: string, keep?: string): void {
  for (const { file, tripId: owner } of coverFiles()) {
    if (owner === tripId && file.name !== keep) discard(file.uri);
  }
}

export function removeCover(tripId: string): void {
  if (Platform.OS === 'web') return;
  removeCoverFiles(tripId);
  emitDataChanged();
}
