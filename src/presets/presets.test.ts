import { describe, expect, it } from 'vitest';
import { checkCardText, checkDeckName, textKey } from '../core/deck/validate';
import { PRESETS } from './index';

/** The keys that occur more than once, so a failure names the cards to fix. */
function repeated(keys: readonly string[]): string[] {
  return keys.filter((key, index) => keys.indexOf(key) !== index);
}

describe.each(PRESETS)('$name', (deck) => {
  it('has a valid name', () => {
    expect(checkDeckName(deck.name)).toEqual({ ok: true, text: deck.name });
  });
  it('has 55 to 70 cards', () => {
    expect(deck.cards.length).toBeGreaterThanOrEqual(55);
    expect(deck.cards.length).toBeLessThanOrEqual(70);
  });
  it('has valid card texts that are already normalised', () => {
    for (const { text } of deck.cards) expect(checkCardText(text)).toEqual({ ok: true, text });
  });
  it('has no card twice', () => {
    expect(repeated(deck.cards.map((card) => textKey(card.text)))).toEqual([]);
  });
  if (deck.style === 'peragain') {
    it('keeps action cards to six words', () => {
      expect(deck.cards.filter((card) => card.text.split(' ').length > 6)).toEqual([]);
    });
  }
});

describe('across decks', () => {
  it('has unique deck and card ids', () => {
    expect(repeated(PRESETS.flatMap((deck) => [deck.id, ...deck.cards.map((card) => card.id)]))).toEqual([]);
  });
  it('has no card in two decks', () => {
    expect(repeated(PRESETS.flatMap((deck) => deck.cards.map((card) => textKey(card.text))))).toEqual([]);
  });
});
