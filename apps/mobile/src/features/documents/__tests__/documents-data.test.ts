import { deleteItem } from '@/features/itinerary/operations';
import { deleteStay } from '@/features/stays/operations';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { ensureDatabaseOwner } from '@/features/trips/sync-meta-repository';
import { deleteTrip } from '@/features/trips/trip-operations';
import { createWorld, type World } from '@/test-utils/reminder-fixtures';

import { MAX_FILE_BYTES, MAX_TRIP_BYTES, REJECTION_MESSAGES } from '../document-rules';
import type { DocumentFileStore } from '../file-store';
import {
  addDocument,
  deleteDocument,
  inspectPickedFile,
  updateDocument,
  ValidationError,
  type PickedFile,
} from '../operations';
import {
  countDocumentsForTarget,
  getDocumentsForTarget,
  getDocumentsForTrip,
  getTripDocumentUsage,
} from '../repository';
import { sweepDocuments } from '../sweep';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

const text = (value: string) => new Uint8Array([...value].map((c) => c.charCodeAt(0)));
const PDF_BYTES = text('%PDF-1.7 fake body');

/** An in-memory store: `picked` are files outside the store (the picker's copies). */
function createFakeStore() {
  const stored = new Map<string, Uint8Array>();
  const picked = new Map<string, { bytes: Uint8Array; size: number }>();
  const state = { failCopy: false, shortCopy: false };
  const store: DocumentFileStore = {
    async copyIn(uri, fileName) {
      if (state.failCopy) {
        // A crash mid-copy leaves a partial file behind.
        stored.set(fileName, new Uint8Array(1));
        throw new Error('disk full');
      }
      const file = picked.get(uri);
      if (file === undefined) throw new Error('missing source');
      stored.set(fileName, state.shortCopy ? file.bytes.slice(0, 1) : file.bytes);
    },
    remove: (fileName) => void stored.delete(fileName),
    list: () => [...stored.keys()],
    exists: (fileName) => stored.has(fileName),
    sizeOf: (fileName) => stored.get(fileName)?.length ?? 0,
    sizeOfUri: (uri) => picked.get(uri)?.size ?? 0,
    async readHead(uri, length) {
      return (picked.get(uri)?.bytes ?? new Uint8Array()).slice(0, length);
    },
    uriOf: (fileName) => `file:///documents/${fileName}`,
    discardTemporary: (uri) => void picked.delete(uri),
  };
  const pick = (
    name: string,
    bytes: Uint8Array,
    size = bytes.length,
    mimeType?: string,
  ): PickedFile => {
    const uri = `file:///cache/${name}-${picked.size}`;
    picked.set(uri, { bytes, size });
    return { uri, name, mimeType: mimeType ?? null };
  };
  return { store, stored, picked, state, pick };
}

let w: World;
let fake: ReturnType<typeof createFakeStore>;
beforeEach(async () => {
  w = await createWorld();
  fake = createFakeStore();
});

const add = (over: Record<string, unknown> = {}, name = 'Bilet.pdf') =>
  addDocument(w.db, fake.store, {
    tripId: w.tripId,
    file: fake.pick(name, PDF_BYTES, PDF_BYTES.length, 'application/pdf'),
    ...over,
  });

describe('addDocument', () => {
  it('copies the file under <id>.<ext>, writes the row and discards the picker copy', async () => {
    const id = await add();
    const [doc] = await getDocumentsForTrip(w.db, w.tripId);
    expect(doc).toMatchObject({
      id,
      display_name: 'Bilet',
      file_name: `${id}.pdf`,
      mime_type: 'application/pdf',
      size_bytes: PDF_BYTES.length,
      item_id: null,
      stay_id: null,
    });
    expect(fake.stored.has(`${id}.pdf`)).toBe(true);
    expect(fake.picked.size).toBe(0);
  });

  it('is local-only: nothing is queued for sync', async () => {
    await add();
    expect(await getOutboxEntries(w.db)).toHaveLength(0);
  });

  it('links to an item or a stay of the same trip', async () => {
    const onItem = await add({ link: { kind: 'item', itemId: w.itemId } });
    await add({ link: { kind: 'stay', stayId: w.stayId } });
    const docs = await getDocumentsForTarget(w.db, { kind: 'item', itemId: w.itemId });
    expect(docs.map((d) => d.id)).toEqual([onItem]);
    expect(await countDocumentsForTarget(w.db, { kind: 'stay', stayId: w.stayId })).toBe(1);
  });

  it('refuses a missing link target and leaves no file', async () => {
    await expect(add({ link: { kind: 'item', itemId: 'nope' } })).rejects.toThrow(ValidationError);
    expect(fake.stored.size).toBe(0);
    expect(await getDocumentsForTrip(w.db, w.tripId)).toHaveLength(0);
  });

  it('rejects a disguised file (a .pdf that is not a PDF) without copying', async () => {
    const file = fake.pick('virus.pdf', text('MZ not a pdf'), 12, 'application/pdf');
    await expect(addDocument(w.db, fake.store, { tripId: w.tripId, file })).rejects.toThrow(
      REJECTION_MESSAGES.spoofed,
    );
    expect(fake.stored.size).toBe(0);
  });

  it('rejects a wrong type and an empty file', async () => {
    const txt = fake.pick('a.txt', text('hello'), 5, 'text/plain');
    await expect(addDocument(w.db, fake.store, { tripId: w.tripId, file: txt })).rejects.toThrow(
      REJECTION_MESSAGES.type,
    );
    const empty = fake.pick('e.pdf', new Uint8Array(), 0, 'application/pdf');
    await expect(addDocument(w.db, fake.store, { tripId: w.tripId, file: empty })).rejects.toThrow(
      REJECTION_MESSAGES.empty,
    );
  });

  it('rejects over 10 MB using the file size, not the picker', async () => {
    const file = fake.pick('big.pdf', PDF_BYTES, MAX_FILE_BYTES + 1, 'application/pdf');
    await expect(addDocument(w.db, fake.store, { tripId: w.tripId, file })).rejects.toThrow(
      /En fazla 10 MB/,
    );
    expect(fake.stored.size).toBe(0);
  });

  it('rejects past the 50 MB trip quota, counting only live documents of that trip', async () => {
    // Rows are written directly: the fake store cannot hold five real 10 MB files.
    for (let i = 0; i < 5; i += 1) {
      await w.db.runAsync(
        `INSERT INTO documents (id, trip_id, display_name, file_name, mime_type, size_bytes, created_at)
         VALUES (?, ?, 'x', ?, 'application/pdf', ?, '2026-05-01T00:00:00.000Z')`,
        `q${i}`,
        w.tripId,
        `q${i}.pdf`,
        MAX_FILE_BYTES,
      );
    }
    expect((await getTripDocumentUsage(w.db, w.tripId)).bytes).toBe(MAX_TRIP_BYTES);
    const file = fake.pick('one-more.pdf', PDF_BYTES, 1000, 'application/pdf');
    await expect(addDocument(w.db, fake.store, { tripId: w.tripId, file })).rejects.toThrow(
      REJECTION_MESSAGES.quota,
    );
    await markDeleted(w.db, 'q0');
    expect(
      (await inspectPickedFile(w.db, fake.store, w.tripId, fake.pick('b.pdf', PDF_BYTES, 1000))).ok,
    ).toBe(true);
  });

  it('removes the partial file when the copy fails', async () => {
    fake.state.failCopy = true;
    await expect(add()).rejects.toThrow(REJECTION_MESSAGES.copy);
    expect(fake.stored.size).toBe(0);
    expect(await getDocumentsForTrip(w.db, w.tripId)).toHaveLength(0);
  });

  it('removes a copy whose size does not match (interrupted copy)', async () => {
    fake.state.shortCopy = true;
    await expect(add()).rejects.toThrow(REJECTION_MESSAGES.copy);
    expect(fake.stored.size).toBe(0);
  });

  it('removes the copied file when the row write fails', async () => {
    await w.db.runAsync('DROP TABLE documents');
    await expect(add()).rejects.toThrow();
    expect(fake.stored.size).toBe(0);
  });

  it('a failed save keeps the picked file so the user can retry', async () => {
    const file = fake.pick('Bilet.pdf', PDF_BYTES, PDF_BYTES.length, 'application/pdf');
    fake.state.failCopy = true;
    await expect(addDocument(w.db, fake.store, { tripId: w.tripId, file })).rejects.toThrow(
      REJECTION_MESSAGES.copy,
    );
    expect(fake.picked.has(file.uri)).toBe(true);
    fake.state.failCopy = false;
    const id = await addDocument(w.db, fake.store, { tripId: w.tripId, file });
    expect(fake.stored.has(`${id}.pdf`)).toBe(true);
    expect(fake.picked.has(file.uri)).toBe(false);
  });

  it('refuses a trip that is gone and leaves no file', async () => {
    await deleteTrip(w.db, w.tripId);
    await expect(add()).rejects.toThrow('Bu seyahat bulunamadı.');
    expect(fake.stored.size).toBe(0);
  });

  it('requires a name', async () => {
    await expect(add({ displayName: '   ' })).rejects.toThrow('Bir ad yaz.');
  });
});

async function markDeleted(db: World['db'], id: string) {
  await db.runAsync(
    "UPDATE documents SET deleted_at = '2026-05-02T00:00:00.000Z' WHERE id = ?",
    id,
  );
}

describe('updateDocument / deleteDocument', () => {
  it('renames and relinks', async () => {
    const id = await add();
    await updateDocument(w.db, id, {
      displayName: ' Uçuş bileti ',
      link: { kind: 'stay', stayId: w.stayId },
    });
    const [doc] = await getDocumentsForTrip(w.db, w.tripId);
    expect(doc).toMatchObject({ display_name: 'Uçuş bileti', stay_id: w.stayId, item_id: null });
    await updateDocument(w.db, id, { displayName: 'Uçuş bileti', link: null });
    expect((await getDocumentsForTrip(w.db, w.tripId))[0]?.stay_id).toBeNull();
  });

  it('delete removes the file and the row', async () => {
    const id = await add();
    await deleteDocument(w.db, fake.store, id);
    expect(fake.stored.size).toBe(0);
    expect(await w.db.getFirstAsync('SELECT id FROM documents WHERE id = ?', id)).toBeNull();
  });

  it('delete of an unknown id is a no-op', async () => {
    await expect(deleteDocument(w.db, fake.store, 'nope')).resolves.toBeUndefined();
  });
});

describe('cascades from record deletes', () => {
  it('deleting an item hides its documents at once; the sweep removes their files', async () => {
    const id = await add({ link: { kind: 'item', itemId: w.itemId } });
    const kept = await add();
    await deleteItem(w.db, w.itemId);
    expect((await getDocumentsForTrip(w.db, w.tripId)).map((d) => d.id)).toEqual([kept]);
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.has(`${id}.pdf`)).toBe(false);
    expect(fake.stored.has(`${kept}.pdf`)).toBe(true);
    expect(await w.db.getFirstAsync('SELECT id FROM documents WHERE id = ?', id)).toBeNull();
  });

  it('"keep documents" unlinks them first, so they survive as trip documents', async () => {
    const id = await add({ link: { kind: 'item', itemId: w.itemId } });
    await deleteItem(w.db, w.itemId, { keepDocuments: true });
    await sweepDocuments(w.db, fake.store);
    const [doc] = await getDocumentsForTrip(w.db, w.tripId);
    expect(doc).toMatchObject({ id, item_id: null });
    expect(fake.stored.has(`${id}.pdf`)).toBe(true);
  });

  it('works the same for stays', async () => {
    const gone = await add({ link: { kind: 'stay', stayId: w.stayId } });
    await deleteStay(w.db, w.stayId);
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.has(`${gone}.pdf`)).toBe(false);

    const w2 = await createWorld();
    const f2 = createFakeStore();
    const id = await addDocument(w2.db, f2.store, {
      tripId: w2.tripId,
      file: f2.pick('a.pdf', PDF_BYTES),
      link: { kind: 'stay', stayId: w2.stayId },
    });
    await deleteStay(w2.db, w2.stayId, { keepDocuments: true });
    await sweepDocuments(w2.db, f2.store);
    expect((await getDocumentsForTrip(w2.db, w2.tripId)).map((d) => d.id)).toEqual([id]);
  });

  it('deleting a trip removes all its documents and files', async () => {
    await add();
    await add({ link: { kind: 'stay', stayId: w.stayId } });
    await deleteTrip(w.db, w.tripId);
    expect(await getDocumentsForTrip(w.db, w.tripId)).toHaveLength(0);
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.size).toBe(0);
    expect(await w.db.getAllAsync('SELECT id FROM documents')).toHaveLength(0);
  });
});

describe('records deleted by a pull (another device)', () => {
  it('an item deleted elsewhere does not erase its documents: they become trip documents', async () => {
    const id = await add({ link: { kind: 'item', itemId: w.itemId } });
    await w.db.runAsync(
      "UPDATE itinerary_items SET deleted_at = '2026-05-03T00:00:00.000Z' WHERE id = ?",
      w.itemId,
    );
    await sweepDocuments(w.db, fake.store);
    const [doc] = await getDocumentsForTrip(w.db, w.tripId);
    expect(doc).toMatchObject({ id, item_id: null });
    expect(fake.stored.has(`${id}.pdf`)).toBe(true);
  });

  it('a stay deleted elsewhere does the same', async () => {
    const id = await add({ link: { kind: 'stay', stayId: w.stayId } });
    await w.db.runAsync(
      "UPDATE stays SET deleted_at = '2026-05-03T00:00:00.000Z' WHERE id = ?",
      w.stayId,
    );
    await sweepDocuments(w.db, fake.store);
    expect(await getDocumentsForTrip(w.db, w.tripId)).toMatchObject([{ id, stay_id: null }]);
    expect(fake.stored.has(`${id}.pdf`)).toBe(true);
  });

  it('a trip deleted elsewhere removes its documents and files', async () => {
    const id = await add();
    await w.db.runAsync(
      "UPDATE trips SET deleted_at = '2026-05-03T00:00:00.000Z' WHERE id = ?",
      w.tripId,
    );
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.has(`${id}.pdf`)).toBe(false);
    expect(await w.db.getAllAsync('SELECT id FROM documents')).toHaveLength(0);
  });
});

describe('sweepDocuments', () => {
  it('removes a file that has no row (crash between copy and insert)', async () => {
    const id = await add();
    fake.stored.set('0190a000-orphan.pdf', PDF_BYTES);
    await sweepDocuments(w.db, fake.store);
    expect([...fake.stored.keys()]).toEqual([`${id}.pdf`]);
  });

  it('finishes a delete that crashed after marking the row', async () => {
    const id = await add();
    await markDeleted(w.db, id);
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.size).toBe(0);
    expect(await w.db.getAllAsync('SELECT id FROM documents')).toHaveLength(0);
  });

  it('keeps a row whose file is missing, so the UI can show it', async () => {
    const id = await add();
    fake.stored.clear();
    await sweepDocuments(w.db, fake.store);
    expect((await getDocumentsForTrip(w.db, w.tripId)).map((d) => d.id)).toEqual([id]);
    expect(fake.store.exists(`${id}.pdf`)).toBe(false);
  });

  it('is idempotent', async () => {
    await add();
    await sweepDocuments(w.db, fake.store);
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.size).toBe(1);
  });

  it('does not delete a file being added: the sweep waits for the lock', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const realCopy = fake.store.copyIn;
    fake.store.copyIn = async (uri, fileName) => {
      await realCopy(uri, fileName);
      await gate; // the file is in the store, its row is not written yet
    };
    const added = add();
    await new Promise((resolve) => setTimeout(resolve, 20));
    let swept = false;
    const sweep = sweepDocuments(w.db, fake.store).then(() => {
      swept = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fake.stored.size).toBe(1);
    expect(swept).toBe(false);
    release();
    const id = await added;
    await sweep;
    expect(fake.stored.has(`${id}.pdf`)).toBe(true);
  });
});

describe('account switch', () => {
  it('a different account does not see the previous documents; their files are swept', async () => {
    await ensureDatabaseOwner(w.db, 'user-a');
    await add();
    await ensureDatabaseOwner(w.db, 'user-a');
    expect(await getDocumentsForTrip(w.db, w.tripId)).toHaveLength(1);
    await ensureDatabaseOwner(w.db, 'user-b');
    expect(await w.db.getAllAsync('SELECT id FROM documents')).toHaveLength(0);
    await sweepDocuments(w.db, fake.store);
    expect(fake.stored.size).toBe(0);
  });
});
