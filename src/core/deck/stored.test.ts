import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { DECK_CARDS_MAX, addCard, newDeck, renameDeck, restyleDeck, type DeckEdit } from './edit';
import { sanitizeDeck } from './stored';
import type { Deck } from './types';

const base = { id: 'deck:a', name: 'Main', style: 'jelasin', createdAt: 1, updatedAt: 2, cards: [] };
const read = (over: Record<string, unknown>) => sanitizeDeck(deepFreeze({ ...base, ...over }));
const cardsOf = (cards: unknown) => read({ cards })?.cards;

function done<E>(edit: DeckEdit<E>): Deck {
  if (!edit.ok) throw new Error('edit refused');
  return edit.deck;
}

describe('sanitizeDeck', () => {
  it('gives back a deck built with the edit functions as an equal new plain object', () => {
    let deck = newDeck('deck:a', 'Main', 'jelasin', 1);
    deck = done(addCard(deck, { id: '1', text: 'satu', author: 'Ani' }, 2));
    deck = done(addCard(deck, { id: '2', text: 'dua' }, 3));
    deck = restyleDeck(done(renameDeck(deck, 'Lain', 4)), 'peragain', 5);
    const result = sanitizeDeck(deepFreeze(deck));
    expect(result).toStrictEqual(deck);
    expect(result).not.toBe(deck);
    expect(result?.cards[0]).not.toBe(deck.cards[0]);
  });
  it('gives back a deck stored without any media as it was', () => {
    const deck = deepFreeze({
      ...base,
      style: 'peragain',
      cards: [
        { id: '1', text: 'satu', author: 'Ani' },
        { id: '2', text: 'dua' },
      ],
    });
    expect(sanitizeDeck(deck)).toStrictEqual(deck);
  });
  it('holds only the known fields', () => {
    expect(read({ evil: 1, cards: [{ id: '1', text: 'satu', evil: 1 }] })).toStrictEqual({
      ...base,
      cards: [{ id: '1', text: 'satu' }],
    });
  });
  it.each<[string, unknown]>([
    ['null', null],
    ['a string', 'x'],
    ['an empty object', {}],
    ['a preset id', { ...base, id: 'preset:a' }],
    ['an empty id', { ...base, id: '' }],
    ['a number id', { ...base, id: 1 }],
    ['no name', { ...base, name: undefined }],
    ['a blank name', { ...base, name: '  ' }],
    ['a too long name', { ...base, name: 'a'.repeat(41) }],
  ])('gives null for %s', (_, value) => {
    expect(sanitizeDeck(value)).toBeNull();
  });
  it('keeps the name normalized', () => {
    expect(read({ name: ' Nama \n Baru ' })?.name).toBe('Nama Baru');
  });
  it('turns an unknown style into jelasin', () => {
    expect(read({ style: 'nyanyi' })?.style).toBe('jelasin');
    expect(read({ style: 'peragain' })?.style).toBe('peragain');
  });
  it('turns times that are not finite numbers into 0', () => {
    expect(read({ createdAt: '1', updatedAt: Number.NaN })).toMatchObject({ createdAt: 0, updatedAt: 0 });
    expect(read({ createdAt: Infinity, updatedAt: undefined })).toMatchObject({ createdAt: 0, updatedAt: 0 });
  });
  it('turns cards that are not an array into none', () => {
    for (const cards of [undefined, 'x', { 0: { id: '1', text: 'satu' } }]) expect(cardsOf(cards)).toEqual([]);
  });
  it('keeps a card only with a new non-empty string id and a passing text', () => {
    const cards = [
      null,
      'x',
      { text: 'tanpa id' },
      { id: '', text: 'id kosong' },
      { id: 5, text: 'id angka' },
      { id: '1', text: ' ' },
      { id: '1', text: ' satu \n kartu ' },
      { id: '1', text: 'id sama' },
      { id: '2', text: 'a'.repeat(61) },
      { id: '3' },
    ];
    expect(cardsOf(cards)).toStrictEqual([{ id: '1', text: 'satu kartu' }]);
  });
  it('still gives a deck whose name or cards count as blank, or as the same, only since they were stored', () => {
    const cards = [
      { id: '1', text: '\u2066', media: { kind: 'photo', mediaId: 'm' } },
      { id: '2', text: 'satu' },
      { id: '3', text: 'sa\u200dtu' },
    ];
    expect(read({ name: '\u202e', cards })).toStrictEqual({ ...base, name: '\u202e', cards });
  });
  it('keeps an author that is a string with something left after normalizing', () => {
    const cards = [' Ani ', '  ', 7, undefined].map((author, i) => ({ id: `${i}`, text: 'satu', author }));
    expect(cardsOf(cards)).toStrictEqual([
      { id: '0', text: 'satu', author: 'Ani' },
      { id: '1', text: 'satu' },
      { id: '2', text: 'satu' },
      { id: '3', text: 'satu' },
    ]);
  });
  it.each([
    { kind: 'photo', mediaId: 'm' },
    { kind: 'wiki', mediaId: 'm' },
    { kind: 'preset', file: 'jajan-mulu/rendang.webp' },
    { kind: 'gif', provider: 'klipy', id: '3891409803962142' },
    { kind: 'gif', provider: 'giphy', id: 'VkpfO6W4D7yB7vSjXy' },
  ])('keeps media of the shape $kind $provider', (media) => {
    expect(cardsOf([{ id: '1', text: 'satu', media }])).toStrictEqual([{ id: '1', text: 'satu', media }]);
  });
  it.each<[string, unknown]>([
    ['not an object', 'photo'],
    ['null', null],
    ['an unknown kind', { kind: 'video', mediaId: 'm' }],
    ['an unknown gif provider', { kind: 'gif', provider: 'x', id: '1' }],
    ['a missing field', { kind: 'photo' }],
    ['a photo with an empty id', { kind: 'photo', mediaId: '' }],
    ['a found picture with an empty id', { kind: 'wiki', mediaId: '' }],
    ['a field of the wrong type', { kind: 'wiki', mediaId: 1 }],
    ['a gif without a string id', { kind: 'gif', provider: 'klipy', id: 1 }],
    ['a gif with an empty id', { kind: 'gif', provider: 'klipy', id: '' }],
    ['a gif with a too long klipy id', { kind: 'gif', provider: 'klipy', id: '1'.repeat(17) }],
    ['a gif with a too long giphy id', { kind: 'gif', provider: 'giphy', id: 'a'.repeat(41) }],
    ['a klipy gif with letters in its id', { kind: 'gif', provider: 'klipy', id: '12a' }],
    ['a giphy gif whose id is an address', { kind: 'gif', provider: 'giphy', id: 'a/../b' }],
    ['an extra field', { kind: 'photo', mediaId: 'm', evil: 1 }],
    ['a preset file outside its folder', { kind: 'preset', file: '../rendang.webp' }],
    ['a preset file that is a link', { kind: 'preset', file: 'https://x/a.webp' }],
    ['a preset without a file', { kind: 'preset', mediaId: 'm' }],
    ['a preset file that is not a string', { kind: 'preset', file: ['a/b.webp'] }],
    ['a preset with an extra field', { kind: 'preset', file: 'a/b.webp', evil: 1 }],
  ])('drops media that is %s and keeps the card', (_, media) => {
    expect(cardsOf([{ id: '1', text: 'satu', media }])).toStrictEqual([{ id: '1', text: 'satu' }]);
  });
  it('keeps at most the maximum number of cards', () => {
    const cards = Array.from({ length: DECK_CARDS_MAX + 2 }, (_, i) => ({ id: `${i}`, text: 'satu' }));
    expect(cardsOf(cards)).toHaveLength(DECK_CARDS_MAX);
  });
});
