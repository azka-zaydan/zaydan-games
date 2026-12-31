import { afterEach, describe, expect, it, vi } from 'vitest';
import { DECK_CARDS_MAX, newDeck } from '../deck/edit';
import { sanitizeDeck } from '../deck/stored';
import type { Card, Deck } from '../deck/types';
import { CREDIT_URL_MAX, type Credit } from '../media/types';
import { deepFreeze } from '../test-support';
import {
  decodeFileDeck,
  deckFileName,
  encodeFileDeck,
  fileCounts,
  packDeck,
  unpackedDeck,
  type FileDeck,
} from './deck-file';
import { PHOTO_BYTES_MAX } from './zip';

const credit: Credit = deepFreeze({
  title: 'Rendang',
  author: 'Budi S.',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
});

const deckOf = (cards: readonly Card[], over: Partial<Deck> = {}): Deck =>
  deepFreeze({ ...newDeck('deck:a', 'jajan', 'jelasin', 1), cards, ...over });

const full: FileDeck = deepFreeze({
  name: 'jajan',
  style: 'peragain',
  cards: [
    { text: 'cilok' },
    { text: 'foto', media: { kind: 'photo', file: 'p/000.jpg' } },
    { text: 'rendang', media: { kind: 'wiki', file: 'p/001.jpg', credit } },
    { text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
    { text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
  ],
});
const FULL_PHOTOS = ['p/000.jpg', 'p/001.jpg'];
const fullJson =
  '{"format":"jidatan-deck","version":1,"name":"jajan","style":"peragain","cards":[{"text":"cilok"},' +
  '{"text":"foto","media":{"kind":"photo","file":"p/000.jpg"}},' +
  '{"text":"rendang","media":{"kind":"wiki","file":"p/001.jpg","credit":{"title":"Rendang","author":"Budi S.",' +
  '"license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0/",' +
  '"source":"https://commons.wikimedia.org/wiki/File:Rendang.jpg"}}},' +
  '{"text":"kaget","media":{"kind":"gif","provider":"klipy","id":"123"}},' +
  '{"text":"gulali","media":{"kind":"preset","file":"jajan-mulu/gulali.webp"}}]}';

describe('packDeck', () => {
  it('takes along every picture that can go, each once, counts the ones that cannot, and drops authors', () => {
    const deck = deckOf([
      { id: '1', text: 'cilok', author: 'Ani' },
      { id: '2', text: 'foto', author: 'Ani', media: { kind: 'photo', mediaId: 'a' } },
      { id: '3', text: 'foto lagi', media: { kind: 'photo', mediaId: 'a' } },
      { id: '4', text: 'hilang', media: { kind: 'photo', mediaId: 'gone' } },
      { id: '5', text: 'gede', media: { kind: 'photo', mediaId: 'big' } },
      { id: '6', text: 'rendang', media: { kind: 'wiki', mediaId: 'w' } },
      { id: '7', text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
      { id: '8', text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
    ]);
    const stored = new Map([
      ['a', { size: PHOTO_BYTES_MAX }],
      ['big', { size: PHOTO_BYTES_MAX + 1 }],
      ['w', { size: 10, credit }],
    ]);
    const { packed, photos, left, merged } = packDeck(deck, stored);
    expect(left).toBe(2);
    expect(merged).toBe(0);
    expect(photos).toStrictEqual([
      { mediaId: 'a', name: 'p/000.jpg' },
      { mediaId: 'w', name: 'p/001.jpg' },
    ]);
    expect(packed).toStrictEqual({
      name: 'jajan',
      style: 'jelasin',
      cards: [
        { text: 'cilok' },
        { text: 'foto', media: { kind: 'photo', file: 'p/000.jpg' } },
        { text: 'foto lagi', media: { kind: 'photo', file: 'p/000.jpg' } },
        { text: 'hilang' },
        { text: 'gede' },
        { text: 'rendang', media: { kind: 'wiki', file: 'p/001.jpg', credit } },
        { text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
        { text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
      ],
    });
    const json = encodeFileDeck(packed);
    expect(json).not.toContain('Ani');
    expect(decodeFileDeck(json, FULL_PHOTOS)).toStrictEqual(packed);
  });
  it('makes one card of a text that several players wrote, with the first picture that can go', () => {
    const deck = deckOf([
      { id: '1', text: 'Monas', author: 'Ani', media: { kind: 'photo', mediaId: 'gone' } },
      { id: '2', text: 'monas', author: 'Budi', media: { kind: 'photo', mediaId: 'b' } },
      { id: '3', text: 'MONAS', author: 'Cici', media: { kind: 'photo', mediaId: 'c' } },
    ]);
    const { packed, photos, left, merged } = packDeck(
      deck,
      new Map([
        ['b', { size: 1 }],
        ['c', { size: 1 }],
      ]),
    );
    expect(left).toBe(1);
    expect(merged).toBe(2);
    expect(photos).toStrictEqual([{ mediaId: 'b', name: 'p/000.jpg' }]);
    expect(packed.cards).toStrictEqual([{ text: 'Monas', media: { kind: 'photo', file: 'p/000.jpg' } }]);
  });

  const packWiki = (own: Credit | undefined) =>
    packDeck(
      deckOf([{ id: '1', text: 'rendang', media: { kind: 'wiki', mediaId: 'w' } }]),
      new Map([['w', { size: 1, ...(own ? { credit: own } : {}) }]]),
    );
  it('leaves a Wikipedia picture behind when its credit cannot go with it', () => {
    for (const own of [undefined, { ...credit, source: 'https://x.test/File:Rendang.jpg' }]) {
      expect(packWiki(own)).toStrictEqual({
        packed: { name: 'jajan', style: 'jelasin', cards: [{ text: 'rendang' }] },
        photos: [],
        left: 1,
        merged: 0,
      });
    }
  });
  it('leaves out a licence link that a reader would refuse, and keeps the picture', () => {
    const { licenseUrl: _, ...bare } = credit;
    const { packed, photos, left } = packWiki({ ...credit, licenseUrl: 'https://x.test/licence' });
    expect(left).toBe(0);
    expect(packed.cards[0].media).toStrictEqual({ kind: 'wiki', file: 'p/000.jpg', credit: bare });
    expect(decodeFileDeck(encodeFileDeck(packed), photos.map(({ name }) => name))).toStrictEqual(packed);
  });
});

describe('packDeck with cards that show nothing', () => {
  it('leaves them out with their pictures, and counts only a card that repeats another one', () => {
    const deck = deckOf([
      { id: '1', text: '\u202e', media: { kind: 'photo', mediaId: 'a' } },
      { id: '2', text: 'Monas', media: { kind: 'photo', mediaId: 'b' } },
      { id: '3', text: '\u2068monas\u2069' },
      { id: '4', text: '\u2066', media: { kind: 'photo', mediaId: 'gone' } },
    ]);
    const stored = new Map([
      ['a', { size: 1 }],
      ['b', { size: 1 }],
    ]);
    const { packed, photos, left, merged } = packDeck(deck, stored);
    expect(packed.cards).toEqual([{ text: 'Monas', media: { kind: 'photo', file: 'p/000.jpg' } }]);
    expect(photos).toEqual([{ mediaId: 'b', name: 'p/000.jpg' }]);
    expect({ left, merged }).toEqual({ left: 0, merged: 1 });
    expect(decodeFileDeck(encodeFileDeck(packed), ['p/000.jpg'])).toEqual(packed);
  });
});

describe('packDeck with half a surrogate pair', () => {
  it('writes the replacement character, so that the deck can be read', () => {
    const cards = [
      { id: '1', text: 'a\ud83d' },
      { id: '2', text: 'a\ude00', author: 'Ani' },
      { id: '3', text: '😀' },
    ];
    const { packed } = packDeck(deckOf(cards, { name: '\ude00jajan' }), new Map());
    expect(packed).toStrictEqual({ name: '\ufffdjajan', style: 'jelasin', cards: [{ text: 'a\ufffd' }, { text: '😀' }] });
    expect(decodeFileDeck(encodeFileDeck(packed), [])).toStrictEqual(packed);
  });
});

describe('encodeFileDeck', () => {
  it('writes every kind of card', () => {
    expect(encodeFileDeck(full)).toBe(fullJson);
  });
  it('writes the keys in the same order whatever order they come in', () => {
    const { title, ...rest } = credit;
    const media = { credit: { ...rest, title }, file: 'p/000.jpg', kind: 'wiki' } as const;
    const json = encodeFileDeck({ cards: [{ media, text: 'x' }], style: 'jelasin', name: 'a' });
    expect(decodeFileDeck(json, ['p/000.jpg'])).not.toBeNull();
  });
});

describe('decodeFileDeck', () => {
  const manifest = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ format: 'jidatan-deck', version: 1, name: 'a', style: 'jelasin', cards: [{ text: 'x' }], ...over });
  const withCards = (...cards: unknown[]) => manifest({ cards });
  const withMedia = (media: unknown) => withCards({ text: 'x', media });
  const withCredit = (over: Record<string, unknown>) =>
    withMedia({ kind: 'wiki', file: 'p/000.jpg', credit: { ...credit, ...over } });
  const commons = (name: string) => withCredit({ source: `https://commons.wikimedia.org/wiki/File:${name}` });
  const numbered = (length: number) => Array.from({ length }, (_, i) => ({ text: `kartu ${i}` }));

  it('gives back what was encoded', () => {
    expect(decodeFileDeck(fullJson, FULL_PHOTOS)).toStrictEqual(full);
    expect(decodeFileDeck(manifest(), [])).toStrictEqual({ name: 'a', style: 'jelasin', cards: [{ text: 'x' }] });
    expect(decodeFileDeck(withCards(...numbered(DECK_CARDS_MAX)), [])?.cards).toHaveLength(DECK_CARDS_MAX);
  });
  it('takes the longest name and text, also in characters of two units', () => {
    const name = '😀'.repeat(40);
    const text = '😀'.repeat(60);
    expect(decodeFileDeck(manifest({ name, cards: [{ text }] }), [])).not.toBeNull();
  });
  // These came through before the characters in them counted as invisible.
  it('takes two cards that differ only by invisible characters', () => {
    const cards = [{ text: 'Monas' }, { text: '\u2068Monas\u2069' }];
    expect(decodeFileDeck(withCards(...cards), [])?.cards).toEqual(cards);
  });
  it('takes a name and a text of only invisible characters', () => {
    const cards = [{ text: '\u202e' }, { text: 'x' }];
    expect(decodeFileDeck(manifest({ name: '\u202e', cards }), [])).toEqual({ name: '\u202e', style: 'jelasin', cards });
  });
  it('takes a credit without a licence link or an author', () => {
    expect(decodeFileDeck(withCredit({ licenseUrl: undefined, author: '' }), ['p/000.jpg'])).not.toBeNull();
  });

  it.each<[string, string]>([
    ['text that is not JSON', '{"format":'],
    ['nothing', ''],
    ['null', 'null'],
    ['an array', '[]'],
    ['another format', manifest({ format: 'deck' })],
    ['another version', manifest({ version: 2 })],
    ['a version that is a string', manifest({ version: '1' })],
    ['another key', manifest({ x: 1 })],
    ['a __proto__ key', manifest().replace('{', '{"__proto__":{},')],
    ['no name', manifest({ name: undefined })],
    ['a name that is not a string', manifest({ name: 1 })],
    ['a blank name', manifest({ name: '' })],
    ['a name of 41 characters', manifest({ name: 'a'.repeat(41) })],
    ['a name that is not normalized', manifest({ name: ' a' })],
    ['a name with half a surrogate pair', manifest({ name: 'a\ud83d' })],
    ['another style', manifest({ style: 'x' })],
    ['no style', manifest({ style: undefined })],
    ['cards that are not an array', manifest({ cards: { 0: { text: 'x' } } })],
    ['an empty list of cards', withCards()],
    ['301 cards', withCards(...numbered(DECK_CARDS_MAX + 1))],
    ['a card that is a string', withCards('x')],
    ['a card that is null', withCards(null)],
    ['a card with another key', withCards({ text: 'x', author: 'Ani' })],
    ['a card without a text', withCards({})],
    ['a blank text', withCards({ text: '' })],
    ['a text of 61 characters', withCards({ text: 'a'.repeat(61) })],
    ['a text that is not normalized', withCards({ text: 'ci\u200blok' })],
    ['a text with half a surrogate pair', withCards({ text: '\ude00a' })],
    ['two cards with the same text', withCards({ text: 'Monas' }, { text: 'monas' })],
    ['a media of null', withMedia(null)],
    ['a media that is a string', withMedia('p/000.jpg')],
    ['a media of another kind', withMedia({ kind: 'video', file: 'p/000.jpg' })],
    ['a KLIPY id with letters', withMedia({ kind: 'gif', provider: 'klipy', id: '12a' })],
    ['a GIF of another provider', withMedia({ kind: 'gif', provider: 'tenor', id: '1' })],
    ['a GIF with another key', withMedia({ kind: 'gif', provider: 'klipy', id: '1', x: 1 })],
    ['a preset outside its folder', withMedia({ kind: 'preset', file: '../a.webp' })],
    ['a preset of more than 100 characters', withMedia({ kind: 'preset', file: `a/${'b'.repeat(94)}.webp` })],
    ['a preset with another key', withMedia({ kind: 'preset', file: 'a/b.webp', x: 1 })],
    ['a stored picture by its id', withMedia({ kind: 'photo', mediaId: 'm' })],
    ['spaces between the values', manifest().replace(',', ', ')],
    ['a key given twice', manifest().replace('"name"', '"name":"b","name"')],
  ])('refuses %s', (_, json) => {
    expect(decodeFileDeck(json, [])).toBeNull();
  });

  it('takes one picture on several cards, in any order, when each describes it the same', () => {
    const photo = { text: 'a', media: { kind: 'photo', file: 'p/001.jpg' } };
    const wiki = { text: 'b', media: { kind: 'wiki', file: 'p/000.jpg', credit } };
    const cards = [photo, wiki, { ...photo, text: 'c' }, { ...wiki, text: 'd' }];
    expect(decodeFileDeck(withCards(...cards), FULL_PHOTOS)?.cards).toStrictEqual(cards);
  });
  it.each([
    ['another credit', { kind: 'wiki', file: 'p/000.jpg', credit: { ...credit, author: 'Cici' } }],
    ['another kind', { kind: 'photo', file: 'p/000.jpg' }],
  ])('refuses one picture with %s on a second card', (_, media) => {
    const first = { text: 'a', media: { kind: 'wiki', file: 'p/000.jpg', credit } };
    expect(decodeFileDeck(withCards(first, { text: 'b', media }), ['p/000.jpg'])).toBeNull();
    expect(decodeFileDeck(withCards({ text: 'b', media }, first), ['p/000.jpg'])).toBeNull();
  });
  it('takes a source with percent escapes', () => {
    expect(decodeFileDeck(commons('Kue_%C3%A9clair%3F.jpg'), ['p/000.jpg'])).not.toBeNull();
  });

  it.each<[string, string]>([
    ['a source that leads to a search', commons('/../Special:Search?search=x')],
    ['a source that leads out of the wiki', commons('/../../w/index.php?title=x')],
    ['a source without a name', commons('')],
    ['a source with a slash', commons('a/Rendang.jpg')],
    ['a source with an encoded slash', commons('a%2FRendang.jpg')],
    ['a source with a backslash', commons('a\\Rendang.jpg')],
    ['a source with a query', commons('Rendang.jpg?x=.jpg')],
    ['a source with a fragment', commons('Rendang.jpg#.jpg')],
    ['a source with a space', commons('Rendang sapi.jpg')],
    ['a source with a no-break space', commons('Rendang\u00a0sapi.jpg')],
    ['a source with a line break', commons('Rendang\n.jpg')],
    ['a source with a control character', commons('Rendang\u0001.jpg')],
    ['a source of another type', commons('Rendang.svg')],
    ['a credit title with half a surrogate pair', withCredit({ title: 'a\ud83d' })],
    ['a credit author with half a surrogate pair', withCredit({ author: 'a\ud83d' })],
    ['a credit licence with half a surrogate pair', withCredit({ license: 'a\ud83d' })],
    ['a picture file that is not a string', withMedia({ kind: 'photo', file: 0 })],
    ['a picture file that is not there', withMedia({ kind: 'photo', file: 'p/001.jpg' })],
    ['a picture file that no card uses', manifest()],
    ['a photo with a credit', withMedia({ kind: 'photo', file: 'p/000.jpg', credit })],
    ['a Wikipedia picture without a credit', withMedia({ kind: 'wiki', file: 'p/000.jpg' })],
    ['a Wikipedia picture with another key', withMedia({ kind: 'wiki', file: 'p/000.jpg', credit, x: 1 })],
    ['a credit with another key', withCredit({ x: 1 })],
    ['a credit without a title', withCredit({ title: '' })],
    ['a credit title that is not normalized', withCredit({ title: ' Rendang' })],
    ['a credit title of 201 characters', withCredit({ title: 'a'.repeat(201) })],
    ['a credit author that is not a string', withCredit({ author: 1 })],
    ['a credit without a licence', withCredit({ license: undefined })],
    ['a source on another site', withCredit({ source: 'https://x.test/wiki/File:Rendang.jpg' })],
    ['a source that is no file page', withCredit({ source: 'https://commons.wikimedia.org/wiki/Rendang' })],
    ['a source that is too long', withCredit({ source: credit.source + 'a'.repeat(CREDIT_URL_MAX) })],
    ['a licence link to another site', withCredit({ licenseUrl: 'https://creativecommons.org.x.test/' })],
    ['a licence link over http', withCredit({ licenseUrl: 'http://creativecommons.org/' })],
    ['a licence link of null', withCredit({ licenseUrl: null })],
  ])('refuses %s', (_, json) => {
    expect(decodeFileDeck(withMedia({ kind: 'photo', file: 'p/000.jpg' }), ['p/000.jpg'])).not.toBeNull();
    expect(decodeFileDeck(json, ['p/000.jpg'])).toBeNull();
  });

  describe('with an overlong text of combining marks', () => {
    afterEach(() => vi.restoreAllMocks());
    const marks = `e${'\u0316\u0301'.repeat(1000)}`;

    it.each([
      ['the name', manifest({ name: marks })],
      ['a card text', withCards({ text: marks })],
      ['a credit title', withCredit({ title: marks })],
      ['a credit author', withCredit({ author: marks })],
      ['a credit licence', withCredit({ license: marks })],
    ])('refuses it as %s before it is normalized', (_, json) => {
      const normalize = vi.spyOn(String.prototype, 'normalize');
      const decoded = decodeFileDeck(json, ['p/000.jpg']);
      const lengths = normalize.mock.contexts.map((text) => String(text).length);
      expect(decoded).toBeNull();
      expect(Math.max(0, ...lengths)).toBeLessThan(marks.length);
    });
  });
});

describe('fileCounts', () => {
  it('counts the cards, those with a GIF and those with any other picture', () => {
    expect(fileCounts(full)).toEqual({ cards: 5, gifs: 1, pictures: 3 });
  });
});

describe('unpackedDeck', () => {
  const unpack = (stored: ReadonlyMap<string, string>) => {
    let n = 0;
    return unpackedDeck(full, { id: 'deck:new', name: 'jajan (2)', now: 7, newId: () => `c${++n}` }, stored);
  };

  it('makes a deck with ids of its own and the stored pictures', () => {
    const deck = unpack(
      new Map([
        ['p/000.jpg', 'm0'],
        ['p/001.jpg', 'm1'],
      ]),
    );
    expect(deck).toStrictEqual({
      id: 'deck:new',
      name: 'jajan (2)',
      style: 'peragain',
      createdAt: 7,
      updatedAt: 7,
      cards: [
        { id: 'c1', text: 'cilok' },
        { id: 'c2', text: 'foto', media: { kind: 'photo', mediaId: 'm0' } },
        { id: 'c3', text: 'rendang', media: { kind: 'wiki', mediaId: 'm1' } },
        { id: 'c4', text: 'kaget', media: { kind: 'gif', provider: 'klipy', id: '123' } },
        { id: 'c5', text: 'gulali', media: { kind: 'preset', file: 'jajan-mulu/gulali.webp' } },
      ],
    });
    expect(sanitizeDeck(deck)).toStrictEqual(deck);
  });
  it('leaves a picture out when it was not stored', () => {
    expect(unpack(new Map()).cards[1]).toStrictEqual({ id: 'c2', text: 'foto' });
  });
});

describe('deckFileName', () => {
  it.each([
    ['Jajan Mulu!! 2', 'jidatan-jajan-mulu-2.zip'],
    ['???', 'jidatan-deck.zip'],
    ['(Kue) Éclair', 'jidatan-kue-éclair.zip'],
    ['../../etc', 'jidatan-etc.zip'],
    ['สวัสดี ครับ', 'jidatan-สวัสดี-ครับ.zip'],
    ['\u2764\uFE0F', 'jidatan-deck.zip'], // a heart, whose second character is a combining mark
    ['a'.repeat(60), `jidatan-${'a'.repeat(40)}.zip`],
    [`${'a'.repeat(39)} b`, `jidatan-${'a'.repeat(39)}.zip`],
  ])('names the file of %j', (name, file) => {
    expect(deckFileName(name)).toBe(file);
  });
});
