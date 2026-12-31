import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Card } from '../core/deck/types';
import { checkCardText, checkDeckName, textKey } from '../core/deck/validate';
import { LICENSE_OK } from '../core/media/wiki';
import { PRESET_DECKS } from './decks';
import { PRESETS, PRESET_CREDITS, presetCredit } from './index';
import sources from './photo-sources.json';
import { fileFor, sanitizePhotoTable, wantedPhotos } from './photo-table';
import photos from './photos.json';

/** The same card written with other capitals or spacing is still the same card. */
const cardKey = (card: Card) => textKey(card.text).replaceAll(' ', '');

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
    expect(repeated(deck.cards.map(cardKey))).toEqual([]);
  });
  if (deck.style === 'peragain') {
    it('keeps action cards to six words', () => {
      expect(deck.cards.filter((card) => card.text.split(' ').length > 6)).toEqual([]);
    });
  }
});

describe('across decks', () => {
  it('has the nine decks in the order they are shown', () => {
    expect(PRESETS.map((deck) => [deck.id, deck.name, deck.style])).toEqual([
      ['preset:fyp-banget', 'FYP Banget', 'jelasin'],
      ['preset:viral-2026', 'Viral 2026', 'jelasin'],
      ['preset:semesta-pop', 'Semesta Pop', 'jelasin'],
      ['preset:jajan-mulu', 'Jajan Mulu', 'jelasin'],
      ['preset:warga-62', 'Warga +62', 'jelasin'],
      ['preset:jalanan', 'Jalanan', 'jelasin'],
      ['preset:kost-kampus-kantor', 'Kost, Kampus, Kantor', 'jelasin'],
      ['preset:peragain-aja', 'Peragain Aja', 'peragain'],
      ['preset:drama-banget', 'Drama Banget', 'peragain'],
    ]);
  });
  it('has unique deck and card ids', () => {
    expect(repeated(PRESETS.flatMap((deck) => [deck.id, ...deck.cards.map((card) => card.id)]))).toEqual([]);
  });
  it('has no card in two decks', () => {
    expect(repeated(PRESETS.flatMap((deck) => deck.cards.map(cardKey)))).toEqual([]);
  });
});

describe('pictures', () => {
  const imageDir = fileURLToPath(new URL('../../public/preset-img/', import.meta.url));
  const table = sanitizePhotoTable(photos);
  const entries = Object.entries(table);
  const asked = wantedPhotos(sources, PRESET_DECKS);

  it('has a sources file without mistakes', () => {
    expect(asked).toMatchObject({ ok: true });
  });
  it('has a table whose entries are all usable', () => {
    expect(table).toEqual(photos);
  });
  it('has exactly the pictures that the sources file asks for, each on a card of a built-in deck', () => {
    const wanted = asked.ok ? asked.wanted.map(({ deck, card }) => `${deck}: ${card}`) : [];
    expect(entries.map(([, { deck, card }]) => `${deck}: ${card}`).sort()).toEqual(wanted.sort());
  });
  it('credits the author that the sources file gives', () => {
    const named = asked.ok ? asked.wanted.filter(({ author }) => author !== undefined) : [];
    expect(named).toHaveLength(7);
    for (const { deck, card, author } of named) {
      const found = entries.find(([, entry]) => entry.deck === deck && entry.card === card);
      expect(found?.[1].credit.author, card).toBe(author);
    }
  });
  it('has no author with words of the catalogue in it', () => {
    const odd = /machine-readable|\btalk\b|User:|\(=/i;
    expect(entries.map(([, { credit }]) => credit.author).filter((author) => odd.test(author))).toEqual([]);
  });
  it('has only licences that the search would take as well', () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.map(([, { credit }]) => credit.license).filter((name) => !LICENSE_OK.test(name))).toEqual([]);
  });
  it('links to the licence wherever it asks for that', () => {
    const attributed = entries.filter(([, { credit }]) => credit.license.startsWith('CC BY'));
    expect(attributed.filter(([, { credit }]) => credit.licenseUrl === undefined).map(([file]) => file)).toEqual([]);
  });
  it('names each file after its deck, card and source', () => {
    for (const [file, { deck, card, sha1 }] of entries) expect(file).toBe(fileFor(deck, card, sha1));
  });
  it('has a file for every entry and an entry for every file', () => {
    const files = existsSync(imageDir)
      ? readdirSync(imageDir, { recursive: true, withFileTypes: true })
          .filter((found) => found.isFile())
          .map((found) => `${found.parentPath}/${found.name}`.replaceAll('\\', '/').split('/').slice(-2).join('/'))
      : [];
    expect(files.sort()).toEqual(Object.keys(photos).sort());
  });
  it('changes nothing else about the decks', () => {
    const plain = PRESETS.map((deck) => ({ ...deck, cards: deck.cards.map(({ media: _, ...card }) => card) }));
    expect(plain).toEqual(PRESET_DECKS);
  });
  it('puts every picture on a card, and gives its credit', () => {
    const shown = PRESETS.flatMap((deck) => deck.cards.flatMap(({ media }) => (media?.kind === 'preset' ? [media.file] : [])));
    expect(shown.sort()).toEqual(Object.keys(photos).sort());
    for (const file of shown) expect(presetCredit(file)).toEqual(table[file].credit);
    expect(PRESET_CREDITS.flatMap(({ lines }) => lines)).toHaveLength(shown.length);
  });
});
