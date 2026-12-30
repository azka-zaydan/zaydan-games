import { newestFirst } from '../core/deck/order';
import { sanitizeDeck } from '../core/deck/stored';
import type { Deck } from '../core/deck/types';
import { attempt, STORES } from './db';

/** Own decks, newest made first. Resolves [] when storage fails. Waits for a database that opens late. */
export function loadDecks(): Promise<Deck[]> {
  return attempt<Deck[]>(
    async (db) => {
      const records: unknown[] = await db.getAll(STORES.decks);
      return records
        .map(sanitizeDeck)
        .filter((deck) => deck !== null)
        .sort(newestFirst);
    },
    [],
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
