import { attempt, STORES } from './db';

export { DB_NAME, DB_VERSION } from './db';

/** Resolves undefined when the key is missing and when storage fails. Waits for a database that opens late. */
export function kvGet(key: string): Promise<unknown> {
  return attempt<unknown>((db) => db.get(STORES.kv, key), undefined, { wait: true });
}

/** Resolves false when storage fails. */
export function kvSet(key: string, value: unknown): Promise<boolean> {
  return attempt(async (db) => {
    await db.put(STORES.kv, value, key);
    return true;
  }, false);
}
