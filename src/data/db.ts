import { openDB, type IDBPDatabase } from 'idb';

export const DB_NAME = 'zaydan-games';
export const DB_VERSION = 2;
export const STORES = { kv: 'kv', decks: 'decks', media: 'media' } as const;

interface Connection {
  /** The open request itself. It settles late, or never, while an older connection holds the database. */
  opening: Promise<IDBPDatabase>;
  /** What a call waits for: rejects instead of waiting when the open is blocked. */
  ready: Promise<IDBPDatabase>;
  blocked: boolean;
}

let connection: Connection | null = null;

function connect(): Connection {
  if (connection) return connection;
  let refuse: (reason: Error) => void = () => {};
  const refused = new Promise<never>((_, reject) => {
    refuse = reject;
  });
  const opening = openDB(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) db.createObjectStore(STORES.kv);
      if (oldVersion < 2) {
        db.createObjectStore(STORES.decks, { keyPath: 'id' });
        db.createObjectStore(STORES.media, { keyPath: 'id' });
      }
    },
    blocked() {
      made.blocked = true;
      refuse(new Error('blocked'));
    },
    // Another tab wants a newer version and cannot upgrade while this one holds the database.
    blocking() {
      drop(made);
    },
    terminated() {
      drop(made);
    },
  });
  const made: Connection = { opening, ready: Promise.race([opening, refused]), blocked: false };
  opening.then(
    () => {
      made.ready = opening;
      made.blocked = false;
    },
    () => drop(made),
  );
  connection = made;
  return made;
}

/** Forgets a connection and closes it, so that the next call opens the database again. */
function drop(stale: Connection): void {
  if (connection === stale) connection = null;
  stale.opening.then(
    (db) => db.close(),
    () => {}, // It never opened, so there is nothing to close.
  );
}

/** Runs `run` on the open database; resolves `fallback` when storage is missing or anything fails. */
export async function attempt<T>(run: (db: IDBPDatabase) => Promise<T>, fallback: T): Promise<T> {
  let used: Connection | null = null;
  try {
    used = connect(); // Inside the try: openDB throws synchronously when storage is missing.
    return await run(await used.ready);
  } catch {
    // A blocked open is kept: a second request would only queue behind it, with no event to say so.
    if (used && !used.blocked) drop(used);
    return fallback;
  }
}
