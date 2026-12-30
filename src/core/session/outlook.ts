import { buildPile } from '../deck/pile';
import { createRng } from '../deck/random';
import type { Deck } from '../deck/types';
import { nextTurn } from './deal';

export interface Outlook {
  readonly cards: number; // in the pile, where cards with the same text are one
  readonly playable: boolean; // somebody can receive a card
}

/** What a session with these decks and players would start with. */
export function outlook(decks: readonly Deck[], players: readonly string[]): Outlook {
  const pile = buildPile(decks, createRng(0)); // The order makes no difference here.
  return { cards: pile.length, playable: nextTurn(pile, players, 0) !== null };
}
