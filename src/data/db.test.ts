// @vitest-environment node
// idb reads the IDB* classes from globals; each test swaps in an empty factory on top of them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deck } from '../core/deck/types';

let db: typeof import('./db');
let kv: typeof import('./kv');
let decks: typeof import('./decks');

const deck: Deck = { id: 'deck:a', name: 'hewan', style: 'jelasin', createdAt: 1, updatedAt: 1, cards: [] };

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  db = await import('./db');
  kv = await import('./kv');
  decks = await import('./decks');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The database as the first release left it: version 1, one store, and a connection that never lets go. */
function openVersion1(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(db.DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('kv').put({ sound: false }, 'jidatan.settings');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function storeNames(): Promise<string[]> {
  return db.attempt<string[]>(async (open) => [...open.objectStoreNames].sort(), []);
}

describe('the database', () => {
  it('starts with exactly the three stores', async () => {
    expect(await storeNames()).toEqual(['decks', 'kv', 'media']);
  });

  it('keys decks and media by id', async () => {
    const paths = await db.attempt<unknown[]>(async (open) => {
      const transaction = open.transaction([db.STORES.decks, db.STORES.media]);
      return [transaction.objectStore(db.STORES.decks).keyPath, transaction.objectStore(db.STORES.media).keyPath];
    }, []);
    expect(paths).toEqual(['id', 'id']);
  });

  it('upgrades a version 1 database and keeps what it holds', async () => {
    (await openVersion1()).close();
    expect(await kv.kvGet('jidatan.settings')).toEqual({ sound: false });
    expect(await storeNames()).toEqual(['decks', 'kv', 'media']);
    expect(await db.attempt(async (open) => open.version, 0)).toBe(2);
    expect(await decks.saveDeck(deck)).toBe(true);
  });
});

describe('while an older connection does not let go', () => {
  it('gives the fallbacks without hanging, then works once that connection closes', async () => {
    const holder = await openVersion1();
    const open = vi.spyOn(indexedDB, 'open');
    expect(await kv.kvGet('jidatan.settings')).toBeUndefined();
    expect(await decks.loadDecks()).toEqual([]);
    expect(await decks.saveDeck(deck)).toBe(false);

    holder.close();
    await vi.waitFor(async () => expect(await decks.saveDeck(deck)).toBe(true));
    expect(await kv.kvGet('jidatan.settings')).toEqual({ sound: false });
    // The open that was blocked is the one in use: no second connection is left behind.
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('closes the late connection for a newer version', async () => {
    const holder = await openVersion1();
    await kv.kvGet('a');
    holder.close();
    await vi.waitFor(async () => expect(await kv.kvSet('a', 1)).toBe(true));
    const blocked = vi.fn();
    const newer = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(db.DB_NAME, db.DB_VERSION + 1);
      request.onblocked = blocked;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(blocked).not.toHaveBeenCalled();
    newer.close();
  });
});

describe('when an open does not answer', () => {
  beforeEach(() => {
    // Only the timeouts: fake-indexeddb needs the rest to deliver its events.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * A version 1 holder with another request for the new version already waiting on it. Open requests queue,
   * so the one made next gets no event at all, not even `blocked`, until the holder closes.
   */
  async function jamQueue(): Promise<IDBDatabase> {
    const holder = await openVersion1();
    await new Promise<void>((resolve, reject) => {
      const first = indexedDB.open(db.DB_NAME, db.DB_VERSION);
      first.onblocked = () => resolve();
      // It gives up its turn without upgrading, which would leave version 2 with no stores.
      first.onupgradeneeded = () => first.transaction?.abort();
      first.onerror = (event) => {
        event.preventDefault();
        reject(first.error);
      };
    });
    return holder;
  }

  it('gives the fallbacks once the limit is up, and not before', async () => {
    const holder = await jamQueue();
    const settled = vi.fn();
    const calls = [kv.kvGet('jidatan.settings'), decks.loadDecks(), decks.saveDeck(deck)];
    for (const call of calls) void call.then(settled);

    await vi.advanceTimersByTimeAsync(db.OPEN_LIMIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledTimes(3);
    expect(await Promise.all(calls)).toEqual([undefined, [], false]);
    holder.close();
  });

  it('uses the same request when it succeeds late', async () => {
    const holder = await jamQueue();
    const open = vi.spyOn(indexedDB, 'open');
    const first = decks.saveDeck(deck);
    await vi.advanceTimersByTimeAsync(db.OPEN_LIMIT_MS);
    expect(await first).toBe(false);
    // Later calls do not wait for the limit again.
    expect(await decks.loadDecks()).toEqual([]);

    holder.close();
    await vi.waitFor(async () => expect(await decks.saveDeck(deck)).toBe(true));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('leaves no timer behind an open that succeeds', async () => {
    expect(await kv.kvSet('a', 1)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
