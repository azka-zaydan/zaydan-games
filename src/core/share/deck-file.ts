// A deck in the form that travels in a file, together with its stored pictures. What comes back from a file was
// written by a stranger, so it is taken only when it is exactly what this file writes.
import { DECK_CARDS_MAX } from '../deck/edit';
import { sanitizeMedia } from '../deck/stored';
import type { Card, CardMedia, Deck, GifProvider, PlayStyle } from '../deck/types';
import { CARD_TEXT_MAX, DECK_NAME_MAX, checkCardText, checkDeckName, textKey, type TextCheck } from '../deck/validate';
import { isStored } from '../media/refs';
import { CREDIT_URL_MAX, isObject, sanitizeCredit, type Credit } from '../media/types';
import { PHOTO_BYTES_MAX, photoName } from './zip';

export type FileMedia =
  | { kind: 'photo'; file: string } // the entry's name in the archive
  | { kind: 'wiki'; file: string; credit: Credit }
  | { kind: 'gif'; provider: GifProvider; id: string }
  | { kind: 'preset'; file: string }; // as in CardMedia

export interface FileCard {
  text: string;
  media?: FileMedia;
}

export interface FileDeck {
  name: string;
  style: PlayStyle;
  cards: readonly FileCard[];
}

type StoredPicture = { size: number; credit?: Credit };

const FORMAT = 'jidatan-deck';
const VERSION = 1;
const FILE_NAME_MAX = 40; // characters of the deck's name in the name of its file

const FILE_PAGE = 'https://commons.wikimedia.org/wiki/File:';
const LICENSE_PAGE = 'https://creativecommons.org/';

// Lengths in UTF-16 units, looked at before anything goes through the whole string: normalizing a very long one
// would freeze the page.
const REF_UNITS_MAX = 100; // a preset file or a GIF's ID
const CREDIT_UNITS_MAX = 400;

const LONE_SURROGATE = /\p{Surrogate}/u; // with the u flag a whole pair is one character, which this does not match

/** Every key of a manifest, in the order they are written. */
const KEYS =
  'format version name style cards text media kind provider id file credit title author license licenseUrl source'.split(
    ' ',
  );

/**
 * The deck as it goes into a file. `stored` gives, by media id, what is known of a stored picture. `left` counts the
 * cards whose picture stays behind: one missing from `stored` or larger than PHOTO_BYTES_MAX, or a Wikipedia picture
 * without a credit that a reader takes. `photos` lists the pictures that go in, each media id once, with the entry
 * name its cards point at. Authors are dropped, so cards that only differed in who wrote them become one, with the
 * first picture that can go.
 */
export function packDeck(
  deck: Deck,
  stored: ReadonlyMap<string, StoredPicture>,
): { packed: FileDeck; photos: { mediaId: string; name: string }[]; left: number } {
  const cards = new Map<string, FileCard>();
  const names = new Map<string, string>(); // media id -> entry name
  const nameOf = (mediaId: string): string => {
    const name = names.get(mediaId) ?? photoName(names.size);
    names.set(mediaId, name);
    return name;
  };
  let left = 0;
  for (const { text, media } of deck.cards) {
    const pack = media && packMedia(media, stored);
    if (media && !pack) left += 1;
    const key = textKey(text);
    const kept = cards.get(key) ?? { text };
    // Only a picture that is used gets a name, since every entry of the archive has to belong to a card.
    cards.set(key, pack && !kept.media ? { ...kept, media: pack(nameOf) } : kept);
  }
  return {
    packed: { name: deck.name, style: deck.style, cards: [...cards.values()] },
    photos: [...names].map(([mediaId, name]) => ({ mediaId, name })),
    left,
  };
}

/** What writes `media` for the file, given the entry name of a stored picture; undefined when it stays behind. */
function packMedia(
  media: CardMedia,
  stored: ReadonlyMap<string, StoredPicture>,
): ((nameOf: (mediaId: string) => string) => FileMedia) | undefined {
  if (!isStored(media)) return () => ({ ...media });
  const { kind, mediaId } = media;
  const picture = stored.get(mediaId);
  if (!picture || picture.size > PHOTO_BYTES_MAX) return undefined;
  if (kind === 'photo') return (nameOf) => ({ kind, file: nameOf(mediaId) });
  const credit = fileCredit(picture.credit);
  return credit ? (nameOf) => ({ kind, file: nameOf(mediaId), credit }) : undefined;
}

export function encodeFileDeck({ name, style, cards }: FileDeck): string {
  // Given a list of keys, `stringify` writes only those, and in the order of the list.
  return JSON.stringify({ format: FORMAT, version: VERSION, name, style, cards }, KEYS);
}

/**
 * null unless `json` is what `encodeFileDeck` writes, passes every check, and its picture files are exactly
 * `photoNames`, each used by at least one card.
 */
export function decodeFileDeck(json: string, photoNames: readonly string[]): FileDeck | null {
  const packed = readDeck(parse(json));
  // Writing it again shows whatever the reading left out or changed: another key at any level, a credit that had to
  // be cleaned, another format or version, spaces, another order of the keys, a key given twice.
  if (!packed || encodeFileDeck(packed) !== json) return null;
  const used = new Set(packed.cards.flatMap(({ media }) => (media && isPicture(media) ? [media.file] : [])));
  const given = new Set(photoNames);
  return used.size === given.size && [...used].every((file) => given.has(file)) ? packed : null;
}

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function readDeck(value: unknown): FileDeck | null {
  if (!isObject(value)) return null;
  const { name, style, cards: list } = value;
  if (!isClean(name, DECK_NAME_MAX, checkDeckName)) return null;
  if (style !== 'jelasin' && style !== 'peragain') return null;
  if (!Array.isArray(list) || list.length < 1 || list.length > DECK_CARDS_MAX) return null;

  const cards: FileCard[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const card = readCard(item);
    if (!card || seen.has(textKey(card.text))) return null;
    seen.add(textKey(card.text));
    cards.push(card);
  }
  return { name, style, cards };
}

function readCard(value: unknown): FileCard | null {
  if (!isObject(value) || !isClean(value.text, CARD_TEXT_MAX, checkCardText)) return null;
  const { text } = value;
  if (!('media' in value)) return { text };
  const media = readMedia(value.media);
  return media && { text, media };
}

function readMedia(value: unknown): FileMedia | null {
  if (!isObject(value)) return null;
  const { kind, file } = value;
  switch (kind) {
    case 'photo':
      return typeof file === 'string' ? { kind, file } : null;
    case 'wiki': {
      const credit = fileCredit(value.credit);
      return typeof file === 'string' && credit ? { kind, file, credit } : null;
    }
    case 'gif':
    case 'preset': {
      if (!isShort(kind === 'gif' ? value.id : file, REF_UNITS_MAX)) return null;
      const media = sanitizeMedia(value);
      return media && !isStored(media) ? media : null;
    }
    default:
      return null;
  }
}

/**
 * The credit as it goes into a file, cleaned; null when it does not name a Commons file page. A licence link to
 * anywhere but Creative Commons is left out.
 */
function fileCredit(value: unknown): Credit | null {
  if (!isObject(value)) return null;
  const { title, author, license, licenseUrl, source } = value;
  if (![title, author, license].every((text) => isShort(text, CREDIT_UNITS_MAX))) return null;
  if (!isShort(source, CREDIT_URL_MAX) || !source.startsWith(FILE_PAGE)) return null;
  const isLinked = isShort(licenseUrl, CREDIT_URL_MAX) && licenseUrl.startsWith(LICENSE_PAGE);
  return sanitizeCredit({ title, author, license, source, ...(isLinked ? { licenseUrl } : {}) });
}

/** Whether `value` is a text of at most `max` characters that passes `check` and is already in the form it gives back. */
function isClean(value: unknown, max: number, check: (raw: string) => TextCheck): value is string {
  // A character takes at most two units.
  if (!isShort(value, 2 * max) || LONE_SURROGATE.test(value)) return false;
  const checked = check(value);
  return checked.ok && checked.text === value;
}

function isShort(value: unknown, units: number): value is string {
  return typeof value === 'string' && value.length <= units;
}

/** Whether the picture itself is in the archive. */
function isPicture(media: FileMedia): media is Extract<FileMedia, { kind: 'photo' | 'wiki' }> {
  return media.kind === 'photo' || media.kind === 'wiki';
}

/** How many cards there are, how many of them have a GIF, and how many another picture. */
export function fileCounts(packed: FileDeck): { cards: number; gifs: number; pictures: number } {
  const media = packed.cards.flatMap((card) => card.media ?? []);
  const gifs = media.filter(({ kind }) => kind === 'gif').length;
  return { cards: packed.cards.length, gifs, pictures: media.length - gifs };
}

/**
 * A deck of the player's own. Each card gets an id from `newId`. `stored` gives the media id of each picture file; a
 * card whose picture it does not know gets none.
 */
export function unpackedDeck(
  packed: FileDeck,
  made: { id: string; name: string; now: number; newId: () => string },
  stored: ReadonlyMap<string, string>,
): Deck {
  const cards = packed.cards.map(({ text, media }): Card => {
    const own = media && unpackMedia(media, stored);
    return { id: made.newId(), text, ...(own ? { media: own } : {}) };
  });
  return { id: made.id, name: made.name, style: packed.style, createdAt: made.now, updatedAt: made.now, cards };
}

function unpackMedia(media: FileMedia, stored: ReadonlyMap<string, string>): CardMedia | undefined {
  if (!isPicture(media)) return { ...media };
  const mediaId = stored.get(media.file);
  return mediaId === undefined ? undefined : { kind: media.kind, mediaId };
}

/**
 * `jidatan-` + the name in lower case with everything but letters and digits turned into single `-`, at most 40
 * characters, `deck` when nothing is left + `.zip`.
 */
export function deckFileName(name: string): string {
  const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const short = [...words.join('-')].slice(0, FILE_NAME_MAX).join('').replace(/-$/, '');
  return `jidatan-${short || 'deck'}.zip`;
}
