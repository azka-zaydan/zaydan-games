import { describe, expect, it } from 'vitest';
import { newDeck } from '../deck/edit';
import type { CardMedia, Deck } from '../deck/types';
import { deepFreeze } from '../test-support';
import { PRESET_FILE, isStored, mediaIds, presetUrl, unreferenced } from './refs';

const photo: CardMedia = { kind: 'photo', mediaId: 'a' };
const wiki: CardMedia = { kind: 'wiki', mediaId: 'b' };
const preset: CardMedia = { kind: 'preset', file: 'jajan-mulu/rendang.webp' };
const gif: CardMedia = { kind: 'gif', provider: 'klipy', id: 'g' };

const deckOf = (...media: (CardMedia | undefined)[]): Deck =>
  deepFreeze({
    ...newDeck('deck:a', 'Main', 'jelasin', 1),
    cards: media.map((m, i) => ({ id: `${i}`, text: `kartu ${i}`, ...(m ? { media: m } : {}) })),
  });

describe('PRESET_FILE', () => {
  it('takes one folder and one webp file of lowercase names', () => {
    expect(PRESET_FILE.test('jajan-mulu/es-teh-2.webp')).toBe(true);
    for (const file of ['rendang.webp', 'a/b/c.webp', '../a.webp', 'a/../b.webp', 'A/b.webp', 'a/b.png', '/a/b.webp', 'a/b.webp?x', 'a/b.webp\n']) {
      expect(PRESET_FILE.test(file), file).toBe(false);
    }
  });
});

describe('isStored', () => {
  it('is true for the kinds whose picture is in storage', () => {
    expect([photo, wiki, preset, gif].map(isStored)).toEqual([true, true, false, false]);
  });
});

describe('mediaIds', () => {
  it('lists the ids of stored pictures, ignoring preset, gif and no media', () => {
    expect(mediaIds(deckOf(photo, preset, undefined, gif, wiki))).toEqual(['a', 'b']);
  });
  it('lists a shared id once', () => {
    expect(mediaIds(deckOf(photo, photo, { kind: 'wiki', mediaId: 'a' }))).toEqual(['a']);
  });
});

describe('unreferenced', () => {
  it('gives the ids no deck points at', () => {
    expect(unreferenced(['a', 'b'], [deckOf(photo)])).toEqual(['b']);
  });
  it('looks through every deck', () => {
    expect(unreferenced(['a', 'b', 'c'], [deckOf(photo), deckOf(wiki)])).toEqual(['c']);
    expect(unreferenced(['a'], [])).toEqual(['a']);
  });
});

describe('presetUrl', () => {
  it('serves a built-in picture from /preset-img/', () => {
    expect(presetUrl('jajan-mulu/rendang.webp')).toBe('/preset-img/jajan-mulu/rendang.webp');
  });
});
