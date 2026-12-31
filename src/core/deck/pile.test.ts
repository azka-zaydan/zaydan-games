import { expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { buildPile, pileSize, pileStyle } from './pile';
import { createRng, shuffle } from './random';
import type { Card, Deck, PlayStyle } from './types';

const deck = (id: string, style: PlayStyle, cards: readonly Card[]): Deck => ({
  id,
  name: id,
  style,
  createdAt: 0,
  updatedAt: 0,
  cards,
});

it('merges decks, keeps every distinct card once, and is repeatable per seed', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: 'Jokowi' }, { id: '2', text: 'Monas' }]);
  const b = deck('b', 'peragain', [{ id: '1', text: 'lagi mancing' }]);
  const pile = buildPile([a, b], createRng(7));
  expect(pile.map((c) => c.text).sort()).toEqual(['Jokowi', 'Monas', 'lagi mancing']);
  expect(buildPile([a, b], createRng(7))).toEqual(pile);
  expect(new Set(pile.map((c) => c.key)).size).toBe(3);
  expect(pile.find((c) => c.text === 'lagi mancing')?.style).toBe('peragain');
});
it('keeps emoji that are joined and the same ones side by side as two cards', () => {
  const texts = ['\u{1F469}\u200d\u{1F680}', '\u{1F469}\u{1F680}', '\u{1F43B}\u200d\u2744\ufe0f', '\u{1F43B}\u2744\ufe0f'];
  const a = deck('a', 'jelasin', texts.map((text, i) => ({ id: `${i}`, text })));
  expect(buildPile([a], createRng(1)).map((c) => c.text).sort()).toEqual([...texts].sort());
});
it('says how many cards there are to deal', () => {
  const blank = deck('a', 'jelasin', [{ id: '1', text: '\u202e' }, { id: '2', text: '\u2066' }]);
  const full = deck('b', 'jelasin', [{ id: '1', text: 'Monas' }, { id: '2', text: 'monas' }, { id: '3', text: 'Jokowi' }]);
  expect(pileSize([])).toBe(0);
  expect(pileSize([blank])).toBe(0);
  expect(pileSize([blank, full])).toBe(2);
});
it('shuffles the cards as listed, deck by deck', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: 'satu' }, { id: '2', text: 'dua' }]);
  const b = deck('b', 'jelasin', [{ id: '3', text: 'tiga' }, { id: '4', text: 'empat' }]);
  expect(buildPile([a, b], createRng(5)).map((c) => c.text)).toEqual(
    shuffle(['satu', 'dua', 'tiga', 'empat'], createRng(5)),
  );
});
it('folds duplicates by text, collecting authors and media', () => {
  const gif = { kind: 'gif', provider: 'klipy', id: 'x1' } as const;
  const a = deck('a', 'jelasin', [{ id: '1', text: 'Jokowi', author: 'Budi' }]);
  const b = deck('b', 'jelasin', [{ id: '9', text: '  jokowi ', author: 'Sari', media: gif }, { id: '8', text: 'JOKOWI', author: 'Budi' }]);
  expect(buildPile([a, b], createRng(1))).toEqual([{ key: 'a:1', text: 'Jokowi', style: 'jelasin', authors: ['Budi', 'Sari'], media: gif }]);
});
it('keeps the style and media of the first occurrence', () => {
  const first = { kind: 'photo', mediaId: 'first' } as const;
  const later = { kind: 'wiki', mediaId: 'later' } as const;
  const a = deck('a', 'peragain', [{ id: '1', text: 'Monas', media: first }]);
  const b = deck('b', 'jelasin', [{ id: '2', text: 'monas', media: later }]);
  expect(buildPile([a, b], createRng(1))).toStrictEqual([
    { key: 'a:1', text: 'Monas', style: 'peragain', authors: [], media: first },
  ]);
});
it('lists trimmed, non-empty authors once each', () => {
  const a = deck('a', 'jelasin', [
    { id: '1', text: 'Monas', author: '  ' },
    { id: '2', text: 'Monas', author: ' Sari ' },
    { id: '3', text: 'Monas', author: '' },
    { id: '4', text: 'Monas' },
    { id: '5', text: 'Monas', author: 'Budi' },
    { id: '6', text: 'Monas', author: 'Sari' },
  ]);
  expect(buildPile([a], createRng(1))[0]?.authors).toEqual(['Sari', 'Budi']);
});
it('normalizes authors and ignores one that shows nothing', () => {
  for (const author of ['\u200b', '  ', '\u200d', '\u00ad \u2060']) {
    const a = deck('a', 'jelasin', [{ id: '1', text: 'Monas', author }]);
    expect(buildPile([a], createRng(1))[0]?.authors).toEqual([]);
  }
  const b = deck('b', 'jelasin', [
    { id: '1', text: 'Monas', author: ' Budi  ' },
    { id: '2', text: 'Monas', author: 'Bu\u200bdi' },
    { id: '3', text: 'Monas', author: 'Sari \n  Dewi' },
  ]);
  expect(buildPile([b], createRng(1))[0]?.authors).toEqual(['Budi', 'Sari Dewi']);
});
it('leaves media out when no duplicate has any', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: 'Monas' }, { id: '2', text: 'monas' }]);
  expect(buildPile([a], createRng(1))).toStrictEqual([
    { key: 'a:1', text: 'Monas', style: 'jelasin', authors: [] },
  ]);
});
it('drops cards whose text is not valid', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: '   ' }, { id: '2', text: 'x'.repeat(61) }, { id: '3', text: 'ok' }]);
  expect(buildPile([a], createRng(1)).map((c) => c.text)).toEqual(['ok']);
});
it('uses the normalized text', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: '  lagi \n mancing ' }]);
  expect(buildPile([a], createRng(1)).map((c) => c.text)).toEqual(['lagi mancing']);
});
it('keeps keys unique when ids collide', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: 'satu' }, { id: '1', text: 'dua' }]);
  expect(new Set(buildPile([a], createRng(1)).map((c) => c.key))).toEqual(new Set(['a:1', 'a:1#2']));
});
it('keeps counting until a key is free', () => {
  const a = deck('a', 'jelasin', [{ id: '1#2', text: 'satu' }, { id: '1', text: 'dua' }]);
  const b = deck('a', 'jelasin', [{ id: '1', text: 'tiga' }]);
  const keys = Object.fromEntries(buildPile([a, b], createRng(1)).map((c) => [c.text, c.key]));
  expect(keys).toEqual({ satu: 'a:1#2', dua: 'a:1', tiga: 'a:1#3' });
});
it('reports the pile style', () => {
  const a = deck('a', 'jelasin', [{ id: '1', text: 'Jokowi' }, { id: '2', text: 'Monas' }]);
  const b = deck('b', 'peragain', [{ id: '1', text: 'lagi mancing' }]);
  expect(pileStyle([])).toBeNull();
  expect(pileStyle(buildPile([a], createRng(1)))).toBe('jelasin');
  expect(pileStyle(buildPile([b], createRng(1)))).toBe('peragain');
  expect(pileStyle(buildPile([a, b], createRng(1)))).toBe('campur');
});
it('does not modify the decks it is given', () => {
  const photo = { kind: 'photo', mediaId: 'p1' } as const;
  const decks = [
    deck('a', 'jelasin', [{ id: '1', text: '  Jokowi ', author: ' Budi ' }, { id: '2', text: 'Monas' }]),
    deck('b', 'peragain', [{ id: '3', text: 'jokowi', author: 'Sari', media: photo }]),
  ];
  const before = structuredClone(decks);
  expect(() => buildPile(deepFreeze(decks), createRng(1))).not.toThrow();
  expect(decks).toStrictEqual(before);
});
