import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../core/test-support';
import { definePreset } from './define';
import {
  attachPhotos,
  creditOf,
  fileFor,
  fileKey,
  listCredits,
  sanitizePhotoTable,
  wantedPhotos,
  type PhotoEntry,
} from './photo-table';

const SHA1 = 'a1b2c3d4e5a1b2c3d4e5a1b2c3d4e5a1b2c3d4e5';
const RENDANG = 'jajan/rendang-a1b2c3d4.webp';
const SATE = 'jajan/sate-ayam-a1b2c3d4.webp';
const BECAK = 'jalan/becak-a1b2c3d4.webp';

const jajan = deepFreeze(definePreset('jajan', 'Jajan', 'jelasin', ['Sate Ayam', 'bakso', 'rendang']));
const jalan = deepFreeze(definePreset('jalan', 'Jalan', 'jelasin', ['becak']));
const kosong = deepFreeze(definePreset('kosong', 'Kosong', 'jelasin', ['satu']));
const decks = [kosong, jalan, jajan];

const credit = (title: string) => ({
  title,
  author: 'Nama',
  license: 'CC BY 4.0',
  source: `https://commons.wikimedia.org/wiki/File:${title}.jpg`,
});
const entry = (deck: string, card: string): PhotoEntry => ({
  deck,
  card,
  width: 640,
  height: 480,
  sha1: 'a1b2c3d4',
  credit: credit(card),
});
const table = deepFreeze({
  [RENDANG]: entry('jajan', 'rendang'),
  [SATE]: entry('jajan', 'sate ayam'),
  [BECAK]: entry('jalan', 'becak'),
});

describe('fileKey', () => {
  it.each([
    ['Teh Botol Sosro', 'teh-botol-sosro'],
    ['  es krim, Mixue! ', 'es-krim-mixue'],
    ['gado-gado', 'gado-gado'],
  ])('turns %j into %j', (text, key) => {
    expect(fileKey(text)).toBe(key);
  });
});

it('fileFor names the deck, the card and the source file', () => {
  expect(fileFor('jajan-mulu', 'rendang', SHA1)).toBe('jajan-mulu/rendang-a1b2c3d4.webp');
});

describe('sanitizePhotoTable', () => {
  it('keeps usable entries', () => {
    expect(sanitizePhotoTable(table)).toStrictEqual(table);
  });
  it('leaves out fields it does not know', () => {
    expect(sanitizePhotoTable({ [RENDANG]: { ...entry('jajan', 'rendang'), extra: 1 } })).toStrictEqual({
      [RENDANG]: entry('jajan', 'rendang'),
    });
  });
  it.each([null, undefined, 7, 'x', [], [entry('jajan', 'rendang')]])('gives an empty table for %j', (value) => {
    expect(sanitizePhotoTable(value)).toStrictEqual({});
  });
  const good = entry('jajan', 'rendang');
  it.each<[string, string, unknown]>([
    ['a file outside its folder', '../rendang.webp', { ...good, deck: '..' }],
    ['a file of another type', 'jajan/rendang.jpg', good],
    ['a file in the folder of another deck', RENDANG, { ...good, deck: 'jaj' }],
    ['no deck', RENDANG, { ...good, deck: undefined }],
    ['no card', RENDANG, { ...good, card: 3 }],
    ['a short sha1', RENDANG, { ...good, sha1: 'a1b2c3d' }],
    ['more of the sha1 than its name has', RENDANG, { ...good, sha1: SHA1 }],
    ['a sha1 that is not hexadecimal', RENDANG, { ...good, sha1: 'g'.repeat(8) }],
    ['a width of 0', RENDANG, { ...good, width: 0 }],
    ['a broken height', RENDANG, { ...good, height: 1.5 }],
    ['a width that is text', RENDANG, { ...good, width: '640' }],
    ['a credit without a source', RENDANG, { ...good, credit: { ...good.credit, source: 'http://x' } }],
    ['no credit', RENDANG, { ...good, credit: undefined }],
    ['nothing in it', RENDANG, null],
  ])('drops an entry with %s', (_, file, value) => {
    expect(sanitizePhotoTable({ [file]: value, [BECAK]: table[BECAK] })).toStrictEqual({ [BECAK]: table[BECAK] });
  });
});

describe('attachPhotos', () => {
  it('puts the pictures on the cards they are for, in spite of other capitals', () => {
    const [sate, bakso, rendang] = jajan.cards;
    expect(attachPhotos(jajan, table)).toStrictEqual({
      ...jajan,
      cards: [
        { ...sate, media: { kind: 'preset', file: SATE } },
        bakso,
        { ...rendang, media: { kind: 'preset', file: RENDANG } },
      ],
    });
  });
  it('gives the very same deck when it has no picture', () => {
    expect(attachPhotos(kosong, table)).toBe(kosong);
    expect(attachPhotos(jajan, { [RENDANG]: entry('jajan', 'bukan kartu') })).toBe(jajan);
  });
  it('does not take the picture of the same card in another deck', () => {
    const other = definePreset('lain', 'Lain', 'jelasin', ['rendang']);
    expect(attachPhotos(other, table)).toBe(other);
  });
});

describe('creditOf', () => {
  it('finds the credit of a file', () => {
    expect(creditOf(table, RENDANG)).toEqual(credit('rendang'));
  });
  it.each(['jajan/lain.webp', 'constructor'])('has none for %s', (file) => {
    expect(creditOf(table, file)).toBeNull();
  });
});

describe('listCredits', () => {
  it('groups by deck, in the order of the decks and of their cards, without decks that have none', () => {
    expect(listCredits(table, decks)).toEqual([
      { deck: jalan, lines: [{ card: 'becak', credit: credit('becak') }] },
      {
        deck: jajan,
        lines: [
          { card: 'Sate Ayam', credit: credit('sate ayam') },
          { card: 'rendang', credit: credit('rendang') },
        ],
      },
    ]);
  });
  it('is empty without pictures', () => {
    expect(listCredits({}, decks)).toEqual([]);
  });
});

describe('wantedPhotos', () => {
  const errorsOf = (sources: unknown, from = decks) => {
    const result = wantedPhotos(sources, from);
    return result.ok ? [] : result.errors;
  };

  it('lists what is asked for, with the text of the card as the deck has it', () => {
    expect(wantedPhotos({ jajan: { 'sate ayam': 'Sate.jpg', rendang: 'R 1.JPG' }, jalan: { becak: 'B.png' } }, decks)).toEqual({
      ok: true,
      wanted: [
        { deck: 'jajan', card: 'Sate Ayam', source: 'Sate.jpg' },
        { deck: 'jajan', card: 'rendang', source: 'R 1.JPG' },
        { deck: 'jalan', card: 'becak', source: 'B.png' },
      ],
    });
  });
  it('takes the name to credit from an entry that gives one', () => {
    expect(wantedPhotos({ jajan: { rendang: { file: 'R.jpg', author: 'Budi' } } }, decks)).toEqual({
      ok: true,
      wanted: [{ deck: 'jajan', card: 'rendang', source: 'R.jpg', author: 'Budi' }],
    });
  });
  it('accepts a file that asks for nothing', () => {
    expect(wantedPhotos({}, decks)).toEqual({ ok: true, wanted: [] });
  });
  it.each<[string, unknown, RegExp]>([
    ['a slug that is no deck', { entah: { rendang: 'R.jpg' } }, /entah.*rendang/],
    ['a card the deck does not have', { jajan: { becak: 'B.jpg' } }, /jajan.*becak/],
    ['an empty file name', { jajan: { rendang: ' ' } }, /jajan.*rendang/],
    ['a file name with File:', { jajan: { rendang: 'File:R.jpg' } }, /jajan.*rendang/],
    ['a file name that is no text', { jajan: { rendang: 7 } }, /jajan.*rendang/],
    ['an entry without a file name', { jajan: { rendang: { author: 'Budi' } } }, /jajan.*rendang/],
    ['an empty author', { jajan: { rendang: { file: 'R.jpg', author: ' ' } } }, /jajan.*rendang/],
    ['a deck that is no list of cards', { jajan: 'R.jpg' }, /jajan/],
    ['something else than an object', [], /./],
  ])('refuses %s', (_, sources, line) => {
    expect(errorsOf(sources)).toEqual([expect.stringMatching(line)]);
  });
  it('refuses two cards of a deck whose pictures would share a name', () => {
    const twins = definePreset('kembar', 'Kembar', 'jelasin', ['es teh', 'es-teh']);
    expect(errorsOf({ kembar: { 'es teh': 'A.jpg', 'es-teh': 'B.jpg' } }, [twins])).toEqual([
      expect.stringMatching(/kembar.*es-teh/),
    ]);
  });
  it('gives every error at once', () => {
    expect(errorsOf({ entah: { a: 'A.jpg' }, jajan: { becak: 'B.jpg', rendang: '' } })).toHaveLength(3);
  });
});
