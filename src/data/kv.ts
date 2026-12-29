import { openDB, type IDBPDatabase } from 'idb';

export const DB_NAME = 'zaydan-games';
export const DB_VERSION = 1;
const STORE = 'kv';

let connection: Promise<IDBPDatabase> | null = null;

function connect(): Promise<IDBPDatabase> {
  if (connection) return connection;
  const opening: Promise<IDBPDatabase> = openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore(STORE);
    },
    // Another tab wants a newer version and cannot upgrade while this one holds the database.
    blocking() {
      drop(opening);
    },
    terminated() {
      drop(opening);
    },
  });
  connection = opening;
  return opening;
}

/** Forgets a connection and closes it, so that the next call opens the database again. */
function drop(stale: Promise<IDBPDatabase>): void {
  if (connection === stale) connection = null;
  stale.then(
    (db) => db.close(),
    () => {}, // It never opened, so there is nothing to close.
  );
}

async function attempt<T>(run: (db: IDBPDatabase) => Promise<T>, fallback: T): Promise<T> {
  let used: Promise<IDBPDatabase> | null = null;
  try {
    used = connect(); // Inside the try: openDB throws synchronously when storage is missing.
    return await run(await used);
  } catch {
    if (used) drop(used);
    return fallback;
  }
}

/** Resolves undefined when the key is missing and when storage fails. */
export function kvGet(key: string): Promise<unknown> {
  return attempt<unknown>((db) => db.get(STORE, key), undefined);
}

/** Resolves false when storage fails. */
export function kvSet(key: string, value: unknown): Promise<boolean> {
  return attempt(async (db) => {
    await db.put(STORE, value, key);
    return true;
  }, false);
}
