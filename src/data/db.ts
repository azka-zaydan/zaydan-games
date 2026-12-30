import { openDB, type IDBPDatabase } from 'idb';

export const DB_NAME = 'zaydan-games';
export const DB_VERSION = 2;
export const STORES = { kv: 'kv', decks: 'decks', media: 'media' } as const;
/** How long a write waits for the database to open. */
export const OPEN_LIMIT_MS = 3000;

interface Connection {
  /** The open request itself. It settles late, or never, while an older connection holds the database. */
  opening: Promise<IDBPDatabase>;
  /** What a write waits for: rejects when the open is blocked or takes longer than the limit. */
  ready: Promise<IDBPDatabase>;
  /** Writes have stopped waiting for this open, which is still pending. */
  waiting: boolean;
}

let connection: Connection | null = null;

function connect(): Connection {
  if (connection) return connection;
  let refuse: (reason: Error) => void = () => {};
  const refused = new Promise<never>((_, reject) => {
    refuse = reject;
  });
  const giveUp = () => {
    made.waiting = true;
    refuse(new Error('the database did not open'));
  };
  const opening = openDB(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) db.createObjectStore(STORES.kv);
      if (oldVersion < 2) {
        db.createObjectStore(STORES.decks, { keyPath: 'id' });
        db.createObjectStore(STORES.media, { keyPath: 'id' });
      }
    },
    blocked: giveUp,
    // Another tab wants a newer version and cannot upgrade while this one holds the database.
    blocking() {
      drop(made);
    },
    terminated() {
      drop(made);
    },
  });
  const made: Connection = { opening, ready: Promise.race([opening, refused]), waiting: false };
  made.ready.catch(() => {}); // Nobody listens to it when only reads are waiting.
  // `blocked` is not sure to fire: a frozen page never hears `versionchange`, and a request queued
  // behind another one gets no event at all.
  const limit = setTimeout(giveUp, OPEN_LIMIT_MS);
  opening.then(
    () => {
      clearTimeout(limit);
      made.ready = opening;
      made.waiting = false;
    },
    () => {
      clearTimeout(limit);
      drop(made);
    },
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

/**
 * Runs `run` on the open database; resolves `fallback` when storage is missing or anything fails.
 * An open that takes too long counts as a failure, unless the call is set to `wait` for it: a read has to,
 * because its fallback says that nothing is stored.
 */
export async function attempt<T>(
  run: (db: IDBPDatabase) => Promise<T>,
  fallback: T,
  { wait = false }: { wait?: boolean } = {},
): Promise<T> {
  let used: Connection | null = null;
  try {
    used = connect(); // Inside the try: openDB throws synchronously when storage is missing.
    return await run(await (wait ? used.opening : used.ready));
  } catch {
    // A pending open is kept: a second request would only queue behind it.
    if (used && !used.waiting) drop(used);
    return fallback;
  }
}
