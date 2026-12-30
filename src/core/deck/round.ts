// The cards the players wrote for each other in the latest round live in one own deck, which the next round
// overwrites.
import { OWN_PREFIX } from './edit';
import type { Deck } from './types';

export const LAST_ROUND_ID = `${OWN_PREFIX}last-round`;

export function isLastRound(deck: Deck): boolean {
  return deck.id === LAST_ROUND_ID;
}

/** The round as a deck of its own: the same cards and `createdAt` under a new id and name, `updatedAt` = now. */
export function keptRound(round: Deck, id: string, name: string, now: number): Deck {
  return { ...round, id, name, updatedAt: now };
}

/** The picks with `from` replaced by `to` in place; the same array when `from` is not picked. */
export function swapPick(picked: readonly string[], from: string, to: string): readonly string[] {
  return picked.includes(from) ? picked.map((id) => (id === from ? to : id)) : picked;
}
