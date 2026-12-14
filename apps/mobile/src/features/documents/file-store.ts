import { Directory, File, Paths } from 'expo-file-system';

/**
 * The only place that touches the file system (ADR 0024). Operations take a store so tests can
 * use an in-memory one. Files live in `<document directory>/documents/` (app-private, not
 * readable by other apps; out of Android's cloud backup because `allowBackup` is off. iOS device
 * backups do include it, see ADR 0024).
 */
export interface DocumentFileStore {
  /** Copies a picked file into the store under `fileName`. Throws when the copy fails. */
  copyIn(sourceUri: string, fileName: string): Promise<void>;
  /** Removes a stored file; a missing file is not an error. */
  remove(fileName: string): void;
  /** Names of every file in the store. */
  list(): string[];
  exists(fileName: string): boolean;
  /** Size of a stored file in bytes. */
  sizeOf(fileName: string): number;
  /** Size of any file by uri (the picked file, before it is copied). */
  sizeOfUri(uri: string): number;
  /** The first `length` bytes of any file by uri. */
  readHead(uri: string, length: number): Promise<Uint8Array>;
  /** A `file://` uri for viewing / sharing a stored file. */
  uriOf(fileName: string): string;
  /** Removes a temporary picker copy; never throws. */
  discardTemporary(uri: string): void;
}

function documentsDirectory(): Directory {
  const directory = new Directory(Paths.document, 'documents');
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }
  return directory;
}

export function createExpoFileStore(): DocumentFileStore {
  const fileOf = (fileName: string): File => new File(documentsDirectory(), fileName);
  return {
    async copyIn(sourceUri, fileName) {
      await new File(sourceUri).copy(fileOf(fileName));
    },
    remove(fileName) {
      const file = fileOf(fileName);
      if (file.exists) file.delete();
    },
    list() {
      return documentsDirectory()
        .list()
        .filter((entry): entry is File => entry instanceof File)
        .map((entry) => entry.name);
    },
    exists: (fileName) => fileOf(fileName).exists,
    sizeOf: (fileName) => fileOf(fileName).size,
    sizeOfUri: (uri) => new File(uri).size,
    async readHead(uri, length) {
      const handle = new File(uri).open();
      try {
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    },
    uriOf: (fileName) => fileOf(fileName).uri,
    discardTemporary(uri) {
      try {
        const file = new File(uri);
        if (file.exists) file.delete();
      } catch {
        // A leftover cache file is harmless: the OS clears the cache directory.
      }
    },
  };
}
