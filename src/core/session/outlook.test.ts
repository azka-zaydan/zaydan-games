import { expect, it } from 'vitest';
import type { Deck } from '../deck/types';
import { deepFreeze } from '../test-support';
import { outlook } from './outlook';

// Each card as its text, or as its text and who wrote it.
const deck = (id: string, ...cards: (string | [text: string, author: string])[]): Deck => ({
  id,
  name: id,
  style: 'jelasin',
  createdAt: 0,
  updatedAt: 0,
  cards: cards.map((card, index) =>
    typeof card === 'string' ? { id: `${index}`, text: card } : { id: `${index}`, text: card[0], author: card[1] },
  ),
});

const PLAYERS = ['Ani', 'Budi'];

it('counts a card that several people wrote, or several decks hold, once', () => {
  const written = deck('w', ['satu', 'Ani'], ['dua', 'Ani'], ['SATU', 'Budi'], ['tiga', 'Budi']);
  expect(outlook([written], PLAYERS)).toEqual({ cards: 3, playable: true });
  expect(outlook([deck('a', 'dua', 'empat'), written], PLAYERS)).toEqual({ cards: 4, playable: true });
});

it('is not playable when everyone wrote every card', () => {
  const same = deck('w', ['satu', 'Ani'], ['dua', 'Ani'], ['satu', 'Budi'], ['dua', 'Budi']);
  expect(outlook([same], PLAYERS)).toEqual({ cards: 2, playable: false });
  expect(outlook([same], [...PLAYERS, 'Citra'])).toEqual({ cards: 2, playable: true });
  expect(outlook([deck('a', 'tiga'), same], PLAYERS)).toEqual({ cards: 3, playable: true });
});

it('is not playable without cards', () => {
  expect(outlook([], PLAYERS)).toEqual({ cards: 0, playable: false });
  expect(outlook([deck('a')], [])).toEqual({ cards: 0, playable: false });
});

it('leaves what it is given alone', () => {
  const decks = deepFreeze([deck('a', 'satu', 'dua')]);
  expect(outlook(decks, deepFreeze([...PLAYERS]))).toEqual({ cards: 2, playable: true });
});
