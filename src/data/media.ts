import { sanitizeMediaRecord, type MediaRecord } from '../core/media/types';
import { attempt, STORES } from './db';

type Listed = { id: string; createdAt: number };

/** Resolves false when the record is not a picture or storage fails. */
export async function saveMedia(record: MediaRecord): Promise<boolean> {
  // A plain copy: IndexedDB cannot clone the reactive proxy a caller may hand in.
  const clean = sanitizeMediaRecord(record);
  if (!clean) return false;
  return attempt(async (db) => {
    await db.put(STORES.media, clean);
    return true;
  }, false);
}

/** Resolves null when there is no such picture or storage fails. Waits for a database that opens late. */
export function loadMedia(id: string): Promise<MediaRecord | null> {
  return attempt<MediaRecord | null>(async (db) => sanitizeMediaRecord(await db.get(STORES.media, id)), null, {
    wait: true,
  });
}

/** Resolves false when storage fails. Deleting a picture that is not there succeeds. */
export async function deleteMedia(ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  return attempt(async (db) => {
    const transaction = db.transaction(STORES.media, 'readwrite');
    await Promise.all([...ids.map((id) => transaction.store.delete(id)), transaction.done]);
    return true;
  }, false);
}

/** When each stored picture was made; 0 for a record that cannot be read, so that it counts as old. Resolves [] when storage fails. Waits for a database that opens late. */
export function listMedia(): Promise<Listed[]> {
  return attempt<Listed[]>(
    async (db) => {
      const listed: Listed[] = [];
      // One record at a time: `getAll` would hold the bytes of every picture at once.
      for await (const cursor of db.transaction(STORES.media).store) {
        const id = cursor.primaryKey;
        // Every picture is stored under a string, and nothing can point at another kind of key.
        if (typeof id !== 'string') continue;
        listed.push({ id, createdAt: sanitizeMediaRecord(cursor.value)?.createdAt ?? 0 });
      }
      return listed;
    },
    [],
    { wait: true },
  );
}
