import { describe, expect, it } from 'vitest';
import { LAST_ROUND_ID, isLastRound, keptRound, swapPick } from './round';
import { sanitizeDeck } from './stored';
import type { Deck } from './types';

const round: Deck = {
  id: LAST_ROUND_ID,
  name: 'permainan terakhir',
  style: 'jelasin',
  createdAt: 1000,
  updatedAt: 2000,
  cards: [
    { id: 'a', text: 'satu', author: 'Ani' },
    { id: 'b', text: 'dua', author: 'Budi' },
  ],
};

describe('the last round', () => {
  it('is an own deck that storage gives back as it is', () => {
    expect(LAST_ROUND_ID).toBe('deck:last-round');
    expect(sanitizeDeck(round)).toEqual(round);
  });

  it('is told by its id alone', () => {
    expect(isLastRound(round)).toBe(true);
    expect(isLastRound({ ...round, id: 'deck:other' })).toBe(false);
    expect(isLastRound({ ...round, id: 'preset:last-round' })).toBe(false);
  });
});

describe('keptRound', () => {
  it('keeps the cards and the day under a new id and name', () => {
    const before = structuredClone(round);
    expect(keptRound(round, 'deck:kept', 'main 1 Jan 2026', 3000)).toEqual({
      ...before,
      id: 'deck:kept',
      name: 'main 1 Jan 2026',
      updatedAt: 3000,
    });
    expect(round).toEqual(before);
  });
});

describe('swapPick', () => {
  it('replaces the pick where it stands', () => {
    const picked = ['x', 'from', 'y'];
    expect(swapPick(picked, 'from', 'to')).toEqual(['x', 'to', 'y']);
    expect(picked).toEqual(['x', 'from', 'y']);
  });

  it('gives back the very same picks when there is nothing to replace', () => {
    const picked = ['x', 'y'];
    expect(swapPick(picked, 'from', 'to')).toBe(picked);
  });
});
