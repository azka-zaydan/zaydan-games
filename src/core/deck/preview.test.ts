import { describe, expect, it } from 'vitest';
import { previewCards } from './preview';
import { createRng } from './random';
import type { Card } from './types';

const cardsOf = (texts: readonly string[]): Card[] => texts.map((text, i) => ({ id: String(i), text }));
const thirtyOfLength = (length: number) =>
  cardsOf(Array.from({ length: 30 }, (_, i) => String(i).padStart(length, 'x')));
// Thirty different texts of 3 to 32 characters.
const mixed = cardsOf(Array.from({ length: 30 }, (_, i) => `${i}-`.padEnd(3 + i, 'x')));

describe('previewCards', () => {
  it('takes five short cards and no more', () => {
    expect(previewCards(thirtyOfLength(4), createRng(1))).toHaveLength(5);
  });

  it('stops before a card that would not fit', () => {
    expect(previewCards(thirtyOfLength(20), createRng(1))).toHaveLength(3);
  });

  it('fills the line up to its last character', () => {
    expect(previewCards(thirtyOfLength(16), createRng(1))).toHaveLength(4);
  });

  it('takes a card that ends on the last character, and none that ends one past it', () => {
    const lengths = (...all: number[]) => cardsOf(all.map((length) => 'x'.repeat(length)));
    for (let seed = 0; seed < 20; seed++) {
      expect(previewCards(lengths(21, 21, 22), createRng(seed))).toHaveLength(3); // 64
      expect(previewCards(lengths(21, 22, 22), createRng(seed))).toHaveLength(2); // 65
    }
  });

  it('always takes two, however long they are', () => {
    expect(previewCards(thirtyOfLength(40), createRng(1))).toHaveLength(2);
  });

  it('shows whole cards from the deck, each once', () => {
    const texts = mixed.map((card) => card.text);
    for (let seed = 0; seed < 20; seed++) {
      const shown = previewCards(mixed, createRng(seed));
      for (const text of shown) expect(texts).toContain(text);
      expect(new Set(shown).size).toBe(shown.length);
    }
  });

  it('gives a small deck as it is', () => {
    expect(previewCards(cardsOf(['cilok']), createRng(1))).toEqual(['cilok']);
  });

  it('gives nothing for an empty deck', () => {
    expect(previewCards([], createRng(1))).toEqual([]);
  });

  it('the same seed gives the same cards', () => {
    expect(previewCards(mixed, createRng(7))).toEqual(previewCards(mixed, createRng(7)));
    expect(previewCards(mixed, createRng(7))).not.toEqual(previewCards(mixed, createRng(8)));
  });

  it('leaves the deck alone', () => {
    const deck = Object.freeze([...mixed]);
    previewCards(deck, createRng(1));
    expect(deck).toEqual(mixed);
  });
});
