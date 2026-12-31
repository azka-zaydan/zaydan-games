import { newestFirst } from '../core/deck/order';
import { sanitizeDeck } from '../core/deck/stored';
import type { Deck } from '../core/deck/types';
import { attempt, STORES } from './db';

interface Loaded {
  decks: Deck[]; // newest made first
  complete: boolean; // storage answered: what it holds is in `decks`, or its pictures are among `spared`
  spared: string[]; // every text in the records that did not come through whole, one of which can be the id of a picture
}

/** Whether cleaning a record cost it neither a card nor the picture of one. */
function isWhole(record: unknown, deck: Deck): boolean {
  if (typeof record !== 'object' || record === null || !('cards' in record) || !Array.isArray(record.cards)) return false;
  const cards: unknown[] = record.cards;
  const pictured = cards.filter((card) => typeof card === 'object' && card !== null && 'media' in card);
  return cards.length === deck.cards.length && pictured.length === deck.cards.filter((card) => card.media).length;
}

/** Every text in `value`, however deep. A record that is damaged can have an id in an unexpected place. */
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [];
}

/** Own decks. None, and not complete, when storage fails. Waits for a database that opens late. */
export function loadDecks(): Promise<Loaded> {
  return attempt<Loaded>(
    async (db) => {
      const records: unknown[] = await db.getAll(STORES.decks);
      const decks: Deck[] = [];
      const spared: string[] = [];
      for (const record of records) {
        const deck = sanitizeDeck(record);
        if (deck) decks.push(deck);
        if (!deck || !isWhole(record, deck)) spared.push(...textsIn(record));
      }
      return { decks: decks.sort(newestFirst), complete: true, spared };
    },
    { decks: [], complete: false, spared: [] },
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
