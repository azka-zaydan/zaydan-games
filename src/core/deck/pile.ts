import { shuffle, type Rng } from './random';
import type { Card, Deck, PileCard, PlayStyle } from './types';
import { checkCardText, textKey } from './validate';

export type PileStyle = PlayStyle | 'campur';

export function buildPile(decks: readonly Deck[], rng: Rng): PileCard[] {
  const cardsByText = new Map<string, PileCard>();
  const takenKeys = new Set<string>();
  for (const deck of decks) {
    for (const card of deck.cards) {
      const check = checkCardText(card.text);
      if (!check.ok) continue;
      const identity = textKey(check.text);
      const kept = cardsByText.get(identity) ?? {
        key: claimKey(`${deck.id}:${card.id}`, takenKeys),
        text: check.text,
        style: deck.style,
        authors: [],
      };
      cardsByText.set(identity, absorb(kept, card));
    }
  }
  return shuffle([...cardsByText.values()], rng);
}

export function pileStyle(pile: readonly PileCard[]): PileStyle | null {
  if (pile.length === 0) return null;
  const [{ style }] = pile;
  return pile.every((card) => card.style === style) ? style : 'campur';
}

function claimKey(base: string, taken: Set<string>): string {
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}#${n}`;
  taken.add(key);
  return key;
}

/** Adds what `card` contributes to the pile card that shares its text. */
function absorb(pileCard: PileCard, card: Card): PileCard {
  const author = card.author?.trim();
  const authors =
    author && !pileCard.authors.includes(author) ? [...pileCard.authors, author] : pileCard.authors;
  const media = pileCard.media ?? card.media;
  return media ? { ...pileCard, authors, media } : { ...pileCard, authors };
}
