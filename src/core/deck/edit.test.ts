import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import {
  DECK_CARDS_MAX,
  OWN_PREFIX,
  PRESET_PREFIX,
  addCard,
  changeCard,
  copyCards,
  isPreset,
  newDeck,
  removeCard,
  renameDeck,
  restyleDeck,
  setCardMedia,
  uniqueName,
  type CardError,
  type DeckEdit,
} from './edit';
import type { Card, CardMedia, Deck } from './types';
import { DECK_NAME_MAX, textLength } from './validate';

const deckOf = (...cards: Card[]): Deck => deepFreeze({ ...newDeck('deck:a', 'Main', 'jelasin', 10), cards });
const preset = (...cards: Card[]): Deck =>
  deepFreeze({ ...newDeck(`${PRESET_PREFIX}a`, 'A', 'peragain', 0), cards });
const full = () => deckOf(...Array.from({ length: DECK_CARDS_MAX }, (_, i) => ({ id: `${i}`, text: `kartu ${i}` })));

function done<E>(edit: DeckEdit<E>): Deck {
  if (!edit.ok) throw new Error(`edit refused: ${String(edit.reason)}`);
  return deepFreeze(edit.deck);
}
const refused = (reason: CardError) => ({ ok: false, reason });

describe('newDeck', () => {
  it('makes an empty deck created and updated now', () => {
    expect(newDeck('deck:a', 'Main', 'peragain', 10)).toEqual({
      id: 'deck:a',
      name: 'Main',
      style: 'peragain',
      createdAt: 10,
      updatedAt: 10,
      cards: [],
    });
  });
  it('tells a preset from an own deck by the id prefix', () => {
    expect([PRESET_PREFIX, OWN_PREFIX]).toEqual(['preset:', 'deck:']);
    expect(isPreset(preset())).toBe(true);
    expect(isPreset(deckOf())).toBe(false);
  });
});

describe('every edit that changes something', () => {
  const deck = deckOf({ id: '1', text: 'satu' });
  const source = preset({ id: 'p1', text: 'dua' });
  it.each<[string, () => Deck]>([
    ['addCard', () => done(addCard(deck, { id: '2', text: 'dua' }, 20))],
    ['changeCard', () => done(changeCard(deck, '1', 'dua', 20))],
    ['removeCard', () => removeCard(deck, '1', 20)],
    ['renameDeck', () => done(renameDeck(deck, 'Lain', 20))],
    ['restyleDeck', () => restyleDeck(deck, 'peragain', 20)],
    ['copyCards', () => copyCards(deck, source, () => 'n', 20)],
    ['setCardMedia', () => setCardMedia(deck, '1', { kind: 'photo', mediaId: 'm' }, 20)],
  ])('sets updatedAt and leaves createdAt: %s', (_, edit) => {
    expect(edit()).toMatchObject({ createdAt: 10, updatedAt: 20 });
  });
});

describe('an edit that changes nothing', () => {
  const deck = deckOf({ id: '1', text: 'satu dua' });
  it('returns the same deck for changeCard to the text it already has', () => {
    const edit = changeCard(deck, '1', ' satu  dua ', 20);
    expect(edit.ok && edit.deck).toBe(deck);
  });
  it('returns the same deck for renameDeck to the same name', () => {
    const edit = renameDeck(deck, ' Main ', 20);
    expect(edit.ok && edit.deck).toBe(deck);
  });
  it('returns the same deck for removeCard of an unknown id', () => {
    expect(removeCard(deck, 'x', 20)).toBe(deck);
  });
  it('returns the same deck for restyleDeck to the same style', () => {
    expect(restyleDeck(deck, 'jelasin', 20)).toBe(deck);
  });
  it('returns the same deck for copyCards of nothing into an empty deck of that style', () => {
    const empty = deckOf();
    expect(copyCards(empty, { ...preset(), style: 'jelasin' }, () => 'n', 20)).toBe(empty);
  });
});

describe('addCard', () => {
  it('appends the card with its text and author stored normalized', () => {
    const deck = done(addCard(deckOf({ id: '1', text: 'satu' }), { id: '2', text: ' es \n teh ', author: ' Ani ' }, 20));
    expect(deck.cards).toEqual([
      { id: '1', text: 'satu' },
      { id: '2', text: 'es teh', author: 'Ani' },
    ]);
  });
  it('leaves out an empty author', () => {
    for (const author of ['', '  ', '\u00AD']) {
      expect(done(addCard(deckOf(), { id: '1', text: 'satu', author }, 20)).cards[0]).toStrictEqual({ id: '1', text: 'satu' });
    }
  });
  it('keeps the media', () => {
    const media = { kind: 'wiki', mediaId: 'm' } as const;
    expect(done(addCard(deckOf(), { id: '1', text: 'satu', media }, 20)).cards).toStrictEqual([
      { id: '1', text: 'satu', media },
    ]);
  });
  it('refuses a duplicate only for the same text key and the same author', () => {
    let deck = deckOf({ id: '1', text: 'Es Teh' });
    expect(addCard(deck, { id: '2', text: 'es  teh' }, 20)).toEqual(refused('duplicate'));
    deck = done(addCard(deck, { id: '2', text: 'es teh', author: 'Ani' }, 20));
    expect(addCard(deck, { id: '3', text: 'ES TEH', author: ' Ani ' }, 20)).toEqual(refused('duplicate'));
    expect(addCard(deck, { id: '3', text: 'ES TEH', author: 'Budi' }, 20).ok).toBe(true);
  });
  it('refuses empty text and counts length in characters', () => {
    expect(addCard(deckOf(), { id: '1', text: '  ' }, 20)).toEqual(refused('empty'));
    expect(addCard(deckOf(), { id: '1', text: '😀'.repeat(60) }, 20).ok).toBe(true);
    expect(addCard(deckOf(), { id: '1', text: '😀'.repeat(61) }, 20)).toEqual(refused('too-long'));
  });
  it('refuses the 301st card, before looking at the text', () => {
    expect(DECK_CARDS_MAX).toBe(300);
    const almost = removeCard(full(), '0', 20);
    expect(addCard(almost, { id: 'x', text: 'baru' }, 20).ok).toBe(true);
    expect(addCard(full(), { id: 'x', text: 'baru' }, 20)).toEqual(refused('full'));
    expect(addCard(full(), { id: 'x', text: '' }, 20)).toEqual(refused('full'));
  });
});

describe('changeCard', () => {
  const card: Card = { id: '2', text: 'dua', author: 'Ani', media: { kind: 'photo', mediaId: 'm' } };
  const deck = deckOf({ id: '1', text: 'satu' }, card, { id: '3', text: 'tiga', author: 'Ani' });

  it('keeps the id, media, author and position, and stores the text normalized', () => {
    expect(done(changeCard(deck, '2', ' dua  baru ', 20)).cards).toEqual([
      deck.cards[0],
      { ...card, text: 'dua baru' },
      deck.cards[2],
    ]);
  });
  it('returns the deck unchanged for an unknown card id', () => {
    const edit = changeCard(deck, 'x', '', 20);
    expect(edit.ok && edit.deck).toBe(deck);
  });
  it('refuses empty and too long text', () => {
    expect(changeCard(deck, '2', ' ', 20)).toEqual(refused('empty'));
    expect(changeCard(deck, '2', 'a'.repeat(61), 20)).toEqual(refused('too-long'));
  });
  it('compares with the other cards only, under the author of the card', () => {
    expect(changeCard(deck, '2', 'TIGA', 20)).toEqual(refused('duplicate'));
    expect(changeCard(deck, '2', 'satu', 20).ok).toBe(true);
    expect(changeCard(deck, '2', 'DUA', 20).ok).toBe(true);
  });
  it('works on a full deck', () => {
    expect(changeCard(full(), '0', 'baru', 20).ok).toBe(true);
  });
});

describe('removeCard', () => {
  it('removes that card only', () => {
    const deck = deckOf({ id: '1', text: 'satu' }, { id: '2', text: 'dua' });
    expect(removeCard(deck, '1', 20).cards).toEqual([{ id: '2', text: 'dua' }]);
  });
});

describe('setCardMedia', () => {
  const media: CardMedia = { kind: 'photo', mediaId: 'm' };
  const deck = deckOf({ id: '1', text: 'satu' }, { id: '2', text: 'dua', author: 'Ani', media });

  it('puts the picture on that card only', () => {
    expect(setCardMedia(deck, '1', media, 20)).toStrictEqual({
      ...deck,
      updatedAt: 20,
      cards: [{ id: '1', text: 'satu', media }, deck.cards[1]],
    });
  });
  it('takes the picture off with null', () => {
    expect(setCardMedia(deck, '2', null, 20).cards[1]).toStrictEqual({ id: '2', text: 'dua', author: 'Ani' });
  });
  it.each<CardMedia>([
    { kind: 'wiki', mediaId: 'm' },
    { kind: 'photo', mediaId: 'n' },
    { kind: 'preset', file: 'a/b.webp' },
    { kind: 'gif', provider: 'giphy', id: 'm' },
  ])('replaces the picture with a $kind one', (next) => {
    expect(setCardMedia(deck, '2', next, 20).cards[1]?.media).toEqual(next);
  });
  it.each<[CardMedia, CardMedia]>([
    [
      { kind: 'preset', file: 'a/b.webp' },
      { kind: 'preset', file: 'a/c.webp' },
    ],
    [
      { kind: 'gif', provider: 'klipy', id: 'g' },
      { kind: 'gif', provider: 'klipy', id: 'h' },
    ],
  ])('tells two media of the same kind apart: %o', (from, to) => {
    const start = deckOf({ id: '1', text: 'satu', media: from });
    expect(setCardMedia(start, '1', to, 20).cards[0]?.media).toEqual(to);
    expect(setCardMedia(start, '1', { ...from }, 20)).toBe(start);
  });
  it('returns the same deck for an unknown card', () => {
    expect(setCardMedia(deck, 'x', media, 20)).toBe(deck);
    expect(setCardMedia(deck, 'x', null, 20)).toBe(deck);
  });
  it('returns the same deck for the media the card already has', () => {
    expect(setCardMedia(deck, '2', { kind: 'photo', mediaId: 'm' }, 20)).toBe(deck);
    expect(setCardMedia(deck, '1', null, 20)).toBe(deck);
  });
});

describe('renameDeck', () => {
  it('stores the name normalized', () => {
    expect(done(renameDeck(deckOf(), ' Nama \n Baru ', 20)).name).toBe('Nama Baru');
  });
  it('refuses an empty or too long name', () => {
    expect(renameDeck(deckOf(), ' ', 20)).toEqual({ ok: false, reason: 'empty' });
    expect(renameDeck(deckOf(), 'a'.repeat(41), 20)).toEqual({ ok: false, reason: 'too-long' });
  });
});

describe('restyleDeck', () => {
  it('sets the play style', () => {
    expect(restyleDeck(deckOf(), 'peragain', 20).style).toBe('peragain');
  });
});

describe('copyCards', () => {
  const newIds = () => {
    let n = 0;
    return () => `n${++n}`;
  };
  it('takes the cards and style of a preset under new ids, keeping the deck id and name', () => {
    const source = preset({ id: 'p1', text: 'satu' }, { id: 'p2', text: 'dua' }, { id: 'p3', text: 'tiga' });
    expect(copyCards(deckOf({ id: '1', text: 'lama' }), source, newIds(), 20)).toEqual({
      id: 'deck:a',
      name: 'Main',
      style: 'peragain',
      createdAt: 10,
      updatedAt: 20,
      cards: [
        { id: 'n1', text: 'satu' },
        { id: 'n2', text: 'dua' },
        { id: 'n3', text: 'tiga' },
      ],
    });
  });
  it('keeps preset media', () => {
    const media = { kind: 'preset', file: 'jajan-mulu/rendang.webp' } as const;
    const source = preset({ id: 'p1', text: 'satu', media });
    expect(copyCards(deckOf(), source, newIds(), 20).cards).toStrictEqual([{ id: 'n1', text: 'satu', media }]);
  });
  it.each(['photo', 'wiki'] as const)('drops %s media, so a copy shares no stored picture', (kind) => {
    const source = deckOf({ id: '1', text: 'satu', media: { kind, mediaId: 'm' } });
    expect(copyCards(deckOf(), source, newIds(), 20).cards).toStrictEqual([{ id: 'n1', text: 'satu' }]);
  });
  it('drops the authors and keeps the media', () => {
    const media = { kind: 'gif', provider: 'klipy', id: 'g' } as const;
    const source = deckOf({ id: '1', text: 'satu', author: 'Ani', media });
    expect(copyCards(deckOf(), source, newIds(), 20).cards).toStrictEqual([{ id: 'n1', text: 'satu', media }]);
  });
});

describe('uniqueName', () => {
  it('returns the name as given when it is free', () => {
    expect(uniqueName('main', [])).toBe('main');
    expect(uniqueName(' main ', ['lain'])).toBe(' main ');
  });
  it('numbers from 2, comparing by text key', () => {
    expect(uniqueName('main', ['MAIN'])).toBe('main (2)');
    expect(uniqueName('main', ['Main', 'main (2)'])).toBe('main (3)');
  });
});

describe('uniqueName at the name limit', () => {
  it.each(['a', '😀'])('shortens the base of a taken 40-character name of %s so the number fits', (char) => {
    const name = char.repeat(DECK_NAME_MAX);
    const result = uniqueName(name, [name]);
    expect(result).toBe(`${char.repeat(35)}… (2)`);
    expect(textLength(result)).toBe(DECK_NAME_MAX);
  });
  it('goes on to (3) when the shortened (2) is taken', () => {
    const name = 'a'.repeat(DECK_NAME_MAX);
    expect(uniqueName(name, [name, `${'A'.repeat(35)}… (2)`])).toBe(`${'a'.repeat(35)}… (3)`);
  });
  it('cuts between two words', () => {
    const name = 'Nongkrong Malem Minggu Bareng Anak Kosan';
    expect(uniqueName(name, [name])).toBe('Nongkrong Malem Minggu Bareng Anak… (2)');
  });
  it('does not end a name that was shortened before in a second "…"', () => {
    const name = 'Nongkrong Malem Minggu Bareng Anak… (2)';
    expect(uniqueName(name, [name])).toBe('Nongkrong Malem Minggu Bareng Anak… (3)');
    expect(uniqueName(`${'a'.repeat(35)}… (2)`, [`${'a'.repeat(35)}… (2)`])).toBe(`${'a'.repeat(35)}… (3)`);
    expect(uniqueName(`${'a'.repeat(34)}… (2)b`, [`${'a'.repeat(34)}… (2)b`])).toBe(`${'a'.repeat(34)}… (2)`);
  });
  it('cuts inside a word when little would be left before it', () => {
    const name = `di ${'a'.repeat(37)}`;
    expect(uniqueName(name, [name])).toBe(`di ${'a'.repeat(32)}… (2)`);
    const half = (before: number) => `${'b'.repeat(before)} ${'a'.repeat(DECK_NAME_MAX - 1 - before)}`;
    expect(uniqueName(half(18), [half(18)])).toBe(`${'b'.repeat(18)}… (2)`);
    expect(uniqueName(half(17), [half(17)])).toBe(`${'b'.repeat(17)} ${'a'.repeat(17)}… (2)`);
  });
  it('trims a space left at the end of the shortened base', () => {
    const name = `${'a'.repeat(35)} bcde`;
    expect(uniqueName(name, [name])).toBe(`${'a'.repeat(35)}… (2)`);
  });
  it('shortens a free name that is over the limit', () => {
    expect(uniqueName('😀'.repeat(41), [])).toBe(`${'😀'.repeat(DECK_NAME_MAX - 1)}…`);
  });
  it('numbers a shortened name that is taken', () => {
    expect(uniqueName('a'.repeat(41), [`${'a'.repeat(DECK_NAME_MAX - 1)}…`])).toBe(`${'a'.repeat(35)}… (2)`);
  });
});
