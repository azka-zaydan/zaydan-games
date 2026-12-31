// The pictures of the built-in decks, as a table that a script writes. It arrives as an argument: Node, which
// runs that script, does not load JSON from these modules.
import { PRESET_PREFIX } from '../core/deck/edit';
import type { Card, Deck } from '../core/deck/types';
import { textKey } from '../core/deck/validate';
import { PRESET_FILE } from '../core/media/refs';
import { isObject, sanitizeCredit, type Credit } from '../core/media/types';

export interface PhotoEntry {
  deck: string; // the slug
  card: string; // the text
  width: number;
  height: number;
  sha1: string; // of the source file, as much of it as `shortHash` gives
  credit: Credit;
}

export type PhotoTable = Readonly<Record<string, PhotoEntry>>; // by file

/** The usable entries of a table as it was read from the file. */
export function sanitizePhotoTable(value: unknown): PhotoTable {
  const table: Record<string, PhotoEntry> = {};
  if (!isObject(value)) return table;
  for (const [file, raw] of Object.entries(value)) {
    const entry = PRESET_FILE.test(file) ? readEntry(raw) : null;
    if (entry && file.startsWith(`${entry.deck}/`)) table[file] = entry;
  }
  return table;
}

function readEntry(value: unknown): PhotoEntry | null {
  if (!isObject(value)) return null;
  const { deck, card, width, height, sha1 } = value;
  if (typeof deck !== 'string' || typeof card !== 'string') return null;
  if (typeof sha1 !== 'string' || !/^[0-9a-f]{8}$/.test(sha1) || !isSide(width) || !isSide(height)) return null;
  const credit = sanitizeCredit(value.credit);
  return credit && { deck, card, width, height, sha1, credit };
}

function isSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** The part of a picture's file name that stands for its card. */
export function fileKey(text: string): string {
  return textKey(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** The part of a source file's hash that is kept. */
export function shortHash(sha1: string): string {
  return sha1.slice(0, 8);
}

/** The source's hash is in the name, so a replaced picture is never shown from a cache under the new credit. */
export function fileFor(slug: string, text: string, sha1: string): string {
  return `${slug}/${fileKey(text)}-${shortHash(sha1)}.webp`;
}

function slugOf(deck: Deck): string {
  return deck.id.slice(PRESET_PREFIX.length);
}

/** Finds the file and the entry for a card of `deck`. */
function finder(deck: Deck, table: PhotoTable): (card: Card) => [file: string, entry: PhotoEntry] | undefined {
  const slug = slugOf(deck);
  const byCard = new Map(
    Object.entries(table)
      .filter(([, entry]) => entry.deck === slug)
      .map((found) => [textKey(found[1].card), found]),
  );
  return (card) => byCard.get(textKey(card.text));
}

/** The deck with its cards' built-in pictures attached; the very same deck when it has none. */
export function attachPhotos(deck: Deck, table: PhotoTable): Deck {
  const find = finder(deck, table);
  if (!deck.cards.some(find)) return deck;
  const cards = deck.cards.map((card): Card => {
    const found = find(card);
    return found ? { ...card, media: { kind: 'preset', file: found[0] } } : card;
  });
  return { ...deck, cards };
}

export function creditOf(table: PhotoTable, file: string): Credit | null {
  return Object.hasOwn(table, file) ? table[file].credit : null;
}

/** Every credit, grouped by deck in the order of `decks`, the cards in the deck's own order; decks without pictures are left out. */
export function listCredits(
  table: PhotoTable,
  decks: readonly Deck[],
): { deck: Deck; lines: { card: string; credit: Credit }[] }[] {
  return decks
    .map((deck) => {
      const find = finder(deck, table);
      const lines = deck.cards.flatMap((card) => {
        const found = find(card);
        return found ? [{ card: card.text, credit: found[1].credit }] : [];
      });
      return { deck, lines };
    })
    .filter(({ lines }) => lines.length > 0);
}

export interface Wanted {
  deck: string; // the slug
  card: string; // the text, as the deck has it
  source: string; // the Commons file name
  author?: string; // the name to credit, where Commons has more than a name
}

/** What the sources file asks for, or everything that is wrong with it. */
export function wantedPhotos(
  sources: unknown,
  decks: readonly Deck[],
): { ok: true; wanted: Wanted[] } | { ok: false; errors: string[] } {
  if (!isObject(sources) || Array.isArray(sources)) return { ok: false, errors: ['the sources are not an object'] };
  const wanted: Wanted[] = [];
  const errors: string[] = [];
  for (const [slug, cards] of Object.entries(sources)) {
    if (!isObject(cards)) {
      errors.push(`${slug}: not a list of cards`);
      continue;
    }
    const deck = decks.find((one) => slugOf(one) === slug);
    const taken = new Map<string, string>(); // the card by the key of its file
    for (const [text, source] of Object.entries(cards)) {
      const where = `${slug}, "${text}"`;
      const card = deck?.cards.find((one) => textKey(one.text) === textKey(text));
      const key = fileKey(text);
      const twin = taken.get(key);
      const { file, author } = isObject(source) ? source : { file: source, author: undefined };
      taken.set(key, text);
      if (!deck) errors.push(`${where}: there is no such deck`);
      else if (!card) errors.push(`${where}: the deck has no such card`);
      else if (typeof file !== 'string' || file.trim() === '') errors.push(`${where}: no file name`);
      else if (file.startsWith('File:')) errors.push(`${where}: the file name starts with "File:"`);
      else if (author !== undefined && (typeof author !== 'string' || author.trim() === '')) errors.push(`${where}: no name of its author`);
      else if (twin !== undefined) errors.push(`${where}: its picture would have the same name as that of "${twin}"`);
      else wanted.push({ deck: slug, card: card.text, source: file, ...(author === undefined ? {} : { author }) });
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, wanted };
}
