import { newestFirst } from '../core/deck/order';
import { sanitizeDeck } from '../core/deck/stored';
import type { Deck } from '../core/deck/types';
import { attempt, STORES } from './db';

interface Loaded {
  decks: Deck[]; // newest made first
  complete: boolean; // storage answered, and every record in it is in `decks`
}

/** Own decks. None, and not complete, when storage fails. Waits for a database that opens late. */
export function loadDecks(): Promise<Loaded> {
  return attempt<Loaded>(
    async (db) => {
      const records: unknown[] = await db.getAll(STORES.decks);
      const decks = records.map(sanitizeDeck).filter((deck) => deck !== null);
      return { decks: decks.sort(newestFirst), complete: decks.length === records.length };
    },
    { decks: [], complete: false },
    { wait: true },
  );
}

/** Resolves false when the deck is not one or storage fails. */
export async function saveDeck(deck: Deck): Promise<boolean> {
  // A plain copy: IndexedDB cannot clone the reactive proxy a caller may hand in.
  const clean = sanitizeDeck(deck);
  if (!clean) return false;
  return attempt(async (db) => {
    await db.put(STORES.decks, clean);
    return true;
  }, false);
}

/** Resolves false when storage fails. Deleting a deck that is not there succeeds. */
export function deleteDeck(id: string): Promise<boolean> {
  return attempt(async (db) => {
    await db.delete(STORES.decks, id);
    return true;
  }, false);
}
