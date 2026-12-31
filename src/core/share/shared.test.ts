import { afterEach, describe, expect, it, vi } from 'vitest';
import { DECK_CARDS_MAX, newDeck } from '../deck/edit';
import { sanitizeDeck } from '../deck/stored';
import type { Card, Deck } from '../deck/types';
import { deepFreeze } from '../test-support';
import {
  COMMONS_FILE_MAX,
  commonsFile,
  decodeShared,
  encodeShared,
  isCommonsFile,
  receivedDeck,
  shareDeck,
  sharedCounts,
  wikiFilesOf,
  type SharedDeck,
} from './shared';

const COMMONS = 'https://commons.wikimedia.org/wiki/';
const fileOf = (source: string) => commonsFile({ title: 'x', author: '', license: 'CC0', source });

describe('commonsFile', () => {
  it('reads the name from the address of a file page', () => {
    expect(fileOf(`${COMMONS}File:Rendang_daging_sapi_asli_Padang.JPG`)).toBe('Rendang daging sapi asli Padang.JPG');
  });
  it('decodes a percent-encoded name', () => {
    expect(fileOf(`${COMMONS}File:Kue_%C3%A9clair.jpg`)).toBe('Kue éclair.jpg');
    expect(fileOf(`${COMMONS}File:Apa_ini%3F.jpg`)).toBe('Apa ini?.jpg');
  });
  it.each([
    ['on another host', 'https://id.wikipedia.org/wiki/File:Rendang.jpg'],
    ['on a host that only starts the same', 'https://commons.wikimedia.org.x.test/wiki/File:Rendang.jpg'],
    ['not over https', 'http://commons.wikimedia.org/wiki/File:Rendang.jpg'],
    ['without "File:"', `${COMMONS}Rendang.jpg`],
    ['with a slash in the name', `${COMMONS}File:/../Rendang.jpg`],
    ['with an encoded slash in the name', `${COMMONS}File:a%2FRendang.jpg`],
    ['with a backslash in the name', `${COMMONS}File:a\\Rendang.jpg`],
    ['with an encoded backslash in the name', `${COMMONS}File:a%5CRendang.jpg`],
    ['without a name', `${COMMONS}File:`],
    ['with a broken percent escape', `${COMMONS}File:Rendang%E0%A4.jpg`],
    ['of an svg', `${COMMONS}File:Rendang.svg`],
    ['that is no address', 'File:Rendang.jpg'],
    ['with a query', `${COMMONS}File:Rendang.jpg?x=.jpg`],
    ['with a fragment', `${COMMONS}File:Rendang.jpg#x.jpg`],
  ])('gives null for a source %s', (_, source) => {
    expect(fileOf(source)).toBeNull();
  });
});

describe('isCommonsFile', () => {
  it.each(['a.jpg', 'a.jpeg', 'a.PNG', 'a.WebP', 'Kue éclair (2), "enak".jpg'])('takes %j', (name) => {
    expect(isCommonsFile(name)).toBe(true);
  });
  it.each([...'#<>[]{}|/\\', '\n', '\u0000', '\u007f', '\u0085'])('refuses a name with %j', (character) => {
    expect(isCommonsFile(`a${character}b.jpg`)).toBe(false);
  });
  it.each([undefined, 1, '', 'a', 'a.svg', 'a.jpg.exe', 'a.jpg ', ' a.jpg', 'a_b.jpg', 'a.jpg\n', 'a\ud83d.jpg'])('refuses %j', (name) => {
    expect(isCommonsFile(name)).toBe(false);
  });
  it('counts the length in bytes', () => {
    expect(isCommonsFile(`${'a'.repeat(COMMONS_FILE_MAX - 4)}.jpg`)).toBe(true);
    expect(isCommonsFile(`${'a'.repeat(COMMONS_FILE_MAX - 3)}.jpg`)).toBe(false);
    expect(isCommonsFile(`${'é'.repeat(118)}.jpg`)).toBe(true); // 240 bytes
    expect(isCommonsFile(`${'é'.repeat(119)}.jpg`)).toBe(false);
  });
});

const deckOf = (cards: readonly Card[], over: Partial<Deck> = {}): Deck =>
  deepFreeze({ ...newDeck('deck:a', 'jajan', 'jelasin', 1), cards, ...over });

const full: SharedDeck = deepFreeze({
  name: 'jajan',
  style: 'peragain',
  cards: [
    { text: 'cilok' },
    { text: 'rendang', media: { kind: 'wiki', file: 'Rendang daging sapi.jpg' } },
    { text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
    { text: 'joget', media: { kind: 'gif', provider: 'giphy', id: 'aB3' } },
    { text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
  ],
});
const fullJson =
  '{"n":"jajan","c":["cilok",["rendang","w:Rendang daging sapi.jpg"],["kaget","k:123"],["joget","g:aB3"],["gulali","p:jajan-mulu/gulali"]],"s":"p"}';

describe('shareDeck', () => {
  it('takes along every picture that can go, counts the ones that cannot, and drops authors', () => {
    const deck = deckOf([
      { id: '1', text: 'cilok', author: 'Ani' },
      { id: '2', text: 'foto', media: { kind: 'photo', mediaId: 'p' } },
      { id: '3', text: 'rendang', media: { kind: 'wiki', mediaId: 'w' } },
      { id: '4', text: 'sate', media: { kind: 'wiki', mediaId: 'unknown' } },
      { id: '5', text: 'kaget', author: 'Ani', media: { kind: 'gif', provider: 'klipy', id: '123' } },
      { id: '6', text: 'joget', media: { kind: 'gif', provider: 'giphy', id: 'aB3' } },
      { id: '7', text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
    ]);
    const { shared, left, merged } = shareDeck(deck, new Map([['w', 'Rendang daging sapi.jpg']]));
    expect(left).toBe(2);
    expect(merged).toBe(0);
    expect(shared).toStrictEqual({
      name: 'jajan',
      style: 'jelasin',
      cards: [
        { text: 'cilok' },
        { text: 'foto' },
        { text: 'rendang', media: { kind: 'wiki', file: 'Rendang daging sapi.jpg' } },
        { text: 'sate' },
        { text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
        { text: 'joget', media: { kind: 'gif', provider: 'giphy', id: 'aB3' } },
        { text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
      ],
    });
    expect(encodeShared(shared)).not.toContain('Ani');
    expect(decodeShared(encodeShared(shared))).toStrictEqual(shared);
  });
  it('makes one card of a text that two players wrote, with the first picture that can go', () => {
    const deck = deckOf([
      { id: '1', text: 'Monas', author: 'Ani', media: { kind: 'photo', mediaId: 'p' } },
      { id: '2', text: 'cilok', author: 'Ani' },
      { id: '3', text: 'monas', author: 'Budi', media: { kind: 'gif', provider: 'klipy', id: '1' } },
      { id: '4', text: 'MONAS', author: 'Cici', media: { kind: 'gif', provider: 'klipy', id: '2' } },
    ]);
    const { shared, left, merged } = shareDeck(deck, new Map());
    expect(left).toBe(1);
    expect(merged).toBe(2);
    expect(shared.cards).toStrictEqual([
      { text: 'Monas', media: { kind: 'gif', provider: 'klipy', id: '1' } },
      { text: 'cilok' },
    ]);
    expect(decodeShared(encodeShared(shared))).toStrictEqual(shared);
  });
  it('counts the cards that stay behind because another one has their text, also when they are several texts', () => {
    const texts = ['cilok', 'Monas', 'monas', 'sate', 'CILOK', 'cilok', 'a\uD83D', 'a\uFFFD'];
    const deck = deckOf(texts.map((text, i) => ({ id: `${i}`, text, author: `pemain ${i}` })));
    const { shared, merged } = shareDeck(deck, new Map());
    expect(merged).toBe(4);
    expect(shared.cards).toHaveLength(4);
  });
  it('writes half a surrogate pair as the replacement character, so that the deck can be read', () => {
    const cards = [
      { id: '1', text: 'a\ud83d' },
      { id: '2', text: 'a\ude00', author: 'Ani' },
      { id: '3', text: '😀' },
    ];
    const { shared } = shareDeck(deckOf(cards, { name: '\ude00jajan' }), new Map());
    expect(shared).toStrictEqual({ name: '\ufffdjajan', style: 'jelasin', cards: [{ text: 'a\ufffd' }, { text: '😀' }] });
    expect(decodeShared(encodeShared(shared))).toStrictEqual(shared);
  });
});

describe('shareDeck with cards that show nothing', () => {
  it('leaves them out, and counts only a card that repeats another one', () => {
    const photo = { kind: 'photo', mediaId: 'm' } as const;
    const deck = deckOf([
      { id: '1', text: '\u202e', media: photo },
      { id: '2', text: 'Monas' },
      { id: '3', text: '\u2068monas\u2069' },
      { id: '4', text: '\u2066' },
    ]);
    const { shared, left, merged } = shareDeck(deck, new Map());
    expect(shared.cards).toEqual([{ text: 'Monas' }]);
    expect({ left, merged }).toEqual({ left: 0, merged: 1 });
    expect(decodeShared(encodeShared(shared))).toEqual(shared);
  });
});

describe('encodeShared', () => {
  it('writes every kind of card, and the style only for peragain', () => {
    expect(encodeShared(full)).toBe(fullJson);
    expect(encodeShared({ name: 'a', style: 'jelasin', cards: [{ text: 'x' }] })).toBe('{"n":"a","c":["x"]}');
  });
});

describe('decodeShared', () => {
  const withCards = (...cards: unknown[]) => JSON.stringify({ n: 'a', c: cards });
  const numbered = (length: number) => Array.from({ length }, (_, i) => `kartu ${i}`);

  it('gives back what was encoded', () => {
    expect(decodeShared(fullJson)).toStrictEqual(full);
    expect(decodeShared(withCards(...numbered(DECK_CARDS_MAX)))?.cards).toHaveLength(DECK_CARDS_MAX);
  });
  it.each<[string, string]>([
    ['text that is not JSON', '{"n":'],
    ['nothing', ''],
    ['null', 'null'],
    ['an array', '[]'],
    ['a string', '"x"'],
    ['another key', '{"n":"a","c":["x"],"x":1}'],
    ['a __proto__ key', '{"n":"a","c":["x"],"__proto__":{}}'],
    ['no name', '{"c":["x"]}'],
    ['no cards', '{"n":"a"}'],
    ['another style', '{"n":"a","c":["x"],"s":"j"}'],
    ['a style of null', '{"n":"a","c":["x"],"s":null}'],
    ['a name that is not a string', '{"n":1,"c":["x"]}'],
    ['a blank name', '{"n":"","c":["x"]}'],
    ['a name of 41 characters', JSON.stringify({ n: 'a'.repeat(41), c: ['x'] })],
    ['a name that is not normalized', '{"n":" a","c":["x"]}'],
    ['cards that are not an array', '{"n":"a","c":{"0":"x"}}'],
    ['an empty list of cards', withCards()],
    ['301 cards', withCards(...numbered(DECK_CARDS_MAX + 1))],
    ['a card that is a number', withCards(1)],
    ['a card that is null', withCards(null)],
    ['a card that is an object', withCards({ 0: 'x', 1: 'k:1' })],
    ['a card array of one', withCards(['x'])],
    ['a card array of three', withCards(['x', 'k:1', 'k:1'])],
    ['a card array with a text that is not a string', withCards([1, 'k:1'])],
    ['a card array with a ref that is not a string', withCards(['x', 1])],
    ['a blank text', withCards('')],
    ['a name with half a surrogate pair', JSON.stringify({ n: 'a\ud83d', c: ['x'] })],
    ['a text with half a surrogate pair', withCards('\ude00a')],
    ['a Commons file with half a surrogate pair', withCards(['x', 'w:a\ud83d.jpg'])],
    ['a preset of more than 100 characters', withCards(['x', `p:a/${'b'.repeat(94)}`])],
    ['a text of 61 characters', withCards('a'.repeat(61))],
    ['a text with a zero-width space', withCards('ci\u200blok')],
    ['a text that is not in its composed form', withCards('e\u0301clair')],
    ['two cards with the same text', withCards('Monas', ['monas', 'k:1'])],
    ['a ref with an unknown prefix', withCards(['x', 'x:1'])],
    ['a ref without a prefix', withCards(['x', '123'])],
    ['a KLIPY id with letters', withCards(['x', 'k:12a'])],
    ['a GIPHY id that is a path', withCards(['x', 'g:a/../b'])],
    ['a Commons file of another type', withCards(['x', 'w:a.svg'])],
    ['a Commons file with an underscore', withCards(['x', 'w:a_b.jpg'])],
    ['a preset outside its folder', withCards(['x', 'p:../a'])],
    ['a preset with its extension', withCards(['x', 'p:a/b.webp'])],
    ['spaces between the values', '{"n":"a", "c":["x"]}'],
    ['keys in another order', '{"c":["x"],"n":"a"}'],
    ['a key given twice', '{"n":"b","n":"a","c":["x"]}'],
  ])('refuses %s', (_, json) => {
    expect(decodeShared(json)).toBeNull();
  });
  it('takes the longest name and text, also in characters of two units', () => {
    expect(decodeShared(JSON.stringify({ n: '😀'.repeat(40), c: ['😀'.repeat(60)] }))).not.toBeNull();
  });

  describe('with an overlong part', () => {
    afterEach(() => vi.restoreAllMocks());
    const marks = `e${'\u0316\u0301'.repeat(100_000)}`;
    const letters = 'a'.repeat(200_000);

    it.each([
      ['a name of combining marks', JSON.stringify({ n: marks, c: ['x'] })],
      ['a text of combining marks', withCards(marks)],
      ['a text of combining marks next to a picture', withCards([marks, 'k:1'])],
      ['a KLIPY id of digits', withCards(['x', `k:${'1'.repeat(200_000)}`])],
      ['a GIPHY id of letters', withCards(['x', `g:${letters}`])],
      ['a Commons file of combining marks', withCards(['x', `w:${marks}.jpg`])],
      ['a preset of letters', withCards(['x', `p:a/${letters}`])],
    ])('refuses %s before it is normalized or matched', (_, json) => {
      const normalize = vi.spyOn(String.prototype, 'normalize');
      const test = vi.spyOn(RegExp.prototype, 'test');
      const decoded = decodeShared(json);
      const read = [...normalize.mock.contexts, ...test.mock.calls.map(([text]) => text)];
      const longest = Math.max(0, ...read.map((text) => String(text).length));
      vi.restoreAllMocks();
      expect(decoded).toBeNull();
      expect(longest).toBeLessThan(1000);
    });
  });
});

// `\u2068` and `\u2069` around a text, or a text of only `\u202e`, came through before they counted as invisible.
describe('decodeShared with invisible characters', () => {
  it('takes two cards that differ in nothing else', () => {
    const cards = [{ text: 'Monas' }, { text: '\u2068Monas\u2069' }];
    expect(decodeShared('{"n":"a","c":["Monas","\u2068Monas\u2069"]}')).toEqual({ name: 'a', style: 'jelasin', cards });
  });
  it('takes a name and a text of nothing else', () => {
    const cards = [{ text: '\u202e' }, { text: 'x' }];
    expect(decodeShared('{"n":"\u202e","c":["\u202e","x"]}')).toEqual({ name: '\u202e', style: 'jelasin', cards });
  });
});

describe('sharedCounts', () => {
  it('counts the cards and each kind of picture', () => {
    expect(sharedCounts(full)).toEqual({ cards: 5, gifs: 2, wiki: 1, preset: 1 });
  });
});

describe('wikiFilesOf', () => {
  it('lists each file once, in card order', () => {
    const wiki = (text: string, file: string) => ({ text, media: { kind: 'wiki', file } as const });
    const cards = [wiki('1', 'b.jpg'), { text: '2' }, wiki('3', 'a.jpg'), wiki('4', 'b.jpg')];
    expect(wikiFilesOf({ name: 'a', style: 'jelasin', cards })).toEqual(['b.jpg', 'a.jpg']);
  });
});

describe('receivedDeck', () => {
  const receive = (stored: ReadonlyMap<string, string>) => {
    let n = 0;
    return receivedDeck(full, { id: 'deck:new', name: 'jajan (2)', now: 7, newId: () => `c${++n}` }, stored);
  };

  it('makes a deck with ids of its own and the pictures that were stored', () => {
    const deck = receive(new Map([['Rendang daging sapi.jpg', 'm']]));
    expect(deck).toStrictEqual({
      id: 'deck:new',
      name: 'jajan (2)',
      style: 'peragain',
      createdAt: 7,
      updatedAt: 7,
      cards: [
        { id: 'c1', text: 'cilok' },
        { id: 'c2', text: 'rendang', media: { kind: 'wiki', mediaId: 'm' } },
        { id: 'c3', text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
        { id: 'c4', text: 'joget', media: { kind: 'gif', provider: 'giphy', id: 'aB3' } },
        { id: 'c5', text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
      ],
    });
    expect(sanitizeDeck(deck)).toStrictEqual(deck);
  });
  it('leaves the picture out when it was not stored', () => {
    const deck = receive(new Map());
    expect(deck.cards[1]).toStrictEqual({ id: 'c2', text: 'rendang' });
    expect(sanitizeDeck(deck)).toStrictEqual(deck);
  });
});
