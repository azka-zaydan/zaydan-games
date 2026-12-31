// A deck in the form that travels in a file, together with its stored pictures. What comes back from a file was
// written by a stranger, so it is taken only when it is exactly what this file writes.
import { DECK_CARDS_MAX } from '../deck/edit';
import { sanitizeMedia } from '../deck/stored';
import type { Card, CardMedia, Deck, GifProvider, PlayStyle } from '../deck/types';
import { CARD_TEXT_MAX, DECK_NAME_MAX, isBlank, plainKey, textKey } from '../deck/validate';
import { isStored } from '../media/refs';
import { CREDIT_URL_MAX, isObject, sanitizeCredit, type Credit } from '../media/types';
import { commonsFile } from './shared';
import { hasLoneSurrogate, isClean, isShort, parse, wellFormed } from './strict';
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

const LICENSE_PAGE = 'https://creativecommons.org/';

// Lengths in UTF-16 units, looked at before anything goes through the whole string.
const REF_UNITS_MAX = 100; // a preset file or a GIF's ID
const CREDIT_UNITS_MAX = 400;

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
 * first picture that can go; `merged` counts the cards that stay behind for that. A card that shows nothing is left out.
 */
export function packDeck(
  deck: Deck,
  stored: ReadonlyMap<string, StoredPicture>,
): { packed: FileDeck; photos: { mediaId: string; name: string }[]; left: number; merged: number } {
  const cards = new Map<string, FileCard>();
  const names = new Map<string, string>(); // media id -> entry name
  const nameOf = (mediaId: string): string => {
    const name = names.get(mediaId) ?? photoName(names.size);
    names.set(mediaId, name);
    return name;
  };
  let left = 0;
  let blank = 0;
  for (const { text: raw, media } of deck.cards) {
    const text = wellFormed(raw);
    if (isBlank(text)) {
      blank += 1;
      continue;
    }
    const pack = media && packMedia(media, stored);
    if (media && !pack) left += 1;
    const key = textKey(text);
    const kept = cards.get(key) ?? { text };
    // Only a picture that is used gets a name, since every entry of the archive has to belong to a card.
    cards.set(key, pack && !kept.media ? { ...kept, media: pack(nameOf) } : kept);
  }
  return {
    packed: { name: wellFormed(deck.name), style: deck.style, cards: [...cards.values()] },
    photos: [...names].map(([mediaId, name]) => ({ mediaId, name })),
    left,
    merged: deck.cards.length - cards.size - Math.min(blank, 1), // the first blank card repeats no other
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
 * `photoNames`, each used by at least one card and described the same by all that use it.
 */
export function decodeFileDeck(json: string, photoNames: readonly string[]): FileDeck | null {
  const packed = readDeck(parse(json));
  // Writing it again shows whatever the reading left out or changed: another key at any level, a credit that had to
  // be cleaned, another format or version, spaces, another order of the keys, a key given twice.
  if (!packed || encodeFileDeck(packed) !== json) return null;
  const used = new Map<string, string>(); // picture file -> its kind and credit
  for (const { media } of packed.cards) {
    if (!media || !isPicture(media)) continue;
    const description = JSON.stringify(media);
    // A picture is stored once, with one credit.
    if ((used.get(media.file) ?? description) !== description) return null;
    used.set(media.file, description);
  }
  const given = new Set(photoNames);
  return used.size === given.size && [...used.keys()].every((file) => given.has(file)) ? packed : null;
}

function readDeck(value: unknown): FileDeck | null {
  if (!isObject(value)) return null;
  const { name, style, cards: list } = value;
  if (!isClean(name, DECK_NAME_MAX)) return null;
  if (style !== 'jelasin' && style !== 'peragain') return null;
  if (!Array.isArray(list) || list.length < 1 || list.length > DECK_CARDS_MAX) return null;

  const cards: FileCard[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const card = readCard(item);
    if (!card || seen.has(plainKey(card.text))) return null;
    seen.add(plainKey(card.text));
    cards.push(card);
  }
  return { name, style, cards };
}

function readCard(value: unknown): FileCard | null {
  if (!isObject(value) || !isClean(value.text, CARD_TEXT_MAX)) return null;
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
 * The credit as it goes into a file, cleaned; null when its source is not the page of one Commons file, since the
 * source becomes a link. A licence link to anywhere but Creative Commons is left out.
 */
function fileCredit(value: unknown): Credit | null {
  if (!isObject(value)) return null;
  const { title, author, license, licenseUrl, source } = value;
  const isText = (text: unknown) => isShort(text, CREDIT_UNITS_MAX) && !hasLoneSurrogate(text);
  if (![title, author, license].every(isText)) return null;
  if (!isShort(source, CREDIT_URL_MAX) || /\s/.test(source)) return null;
  const isLinked = isShort(licenseUrl, CREDIT_URL_MAX) && licenseUrl.startsWith(LICENSE_PAGE);
  const credit = sanitizeCredit({ title, author, license, source, ...(isLinked ? { licenseUrl } : {}) });
  return credit && commonsFile(credit) !== null ? credit : null;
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
 * `jidatan-` + the name in lower case with everything but letters, their combining marks and digits turned into single
 * `-`, at most 40 characters, `deck` when nothing is left + `.zip`.
 */
export function deckFileName(name: string): string {
  // Emoji have combining marks too, so a word does not start with one.
  const words = name.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
  const short = [...words.join('-')].slice(0, FILE_NAME_MAX).join('').replace(/-$/, '');
  return `jidatan-${short || 'deck'}.zip`;
}
