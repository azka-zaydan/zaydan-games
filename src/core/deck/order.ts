import type { Deck } from './types';

/** Compares two decks for a list with the newest made first, ties by id. */
export function newestFirst(a: Deck, b: Deck): number {
  return b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1);
}
