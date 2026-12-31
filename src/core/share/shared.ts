// A deck in the form that travels in a link. What comes back from a link was written by a stranger, so it is taken
// only when it is exactly what this file writes.
import { DECK_CARDS_MAX } from '../deck/edit';
import type { Card, CardMedia, Deck, GifProvider, PlayStyle } from '../deck/types';
import { CARD_TEXT_MAX, DECK_NAME_MAX, checkCardText, checkDeckName, textKey } from '../deck/validate';
import { isGifId } from '../media/gif';
import { PRESET_FILE } from '../media/refs';
import { isObject, type Credit } from '../media/types';
import { FILE_PAGE, hasLoneSurrogate, isClean, isShort, parse, wellFormed } from './strict';

export const COMMONS_FILE_MAX = 240; // UTF-8 bytes of a Commons file name

export type SharedMedia =
  | { kind: 'gif'; provider: GifProvider; id: string }
  | { kind: 'wiki'; file: string } // a Commons file name with its extension, with spaces, without "File:"
  | { kind: 'preset'; file: string }; // as in CardMedia

export interface SharedCard {
  text: string;
  media?: SharedMedia;
}

export interface SharedDeck {
  name: string;
  style: PlayStyle;
  cards: readonly SharedCard[];
}

// Lengths in UTF-16 units, looked at before a pattern runs on the string.
const GIF_ID_UNITS_MAX = 40;
const PRESET_UNITS_MAX = 100;

const NOT_IN_FILE = /[#<>[\]{}|/\\_\u0000-\u001F\u007F-\u009F]/;
const PICTURE_EXTENSION = /\.(jpe?g|png|webp)$/i;
const PRESET_EXTENSION = '.webp';

/** The Commons file a credit belongs to, from its `source`; null when that is not a Commons file page or the name fails `isCommonsFile`. */
export function commonsFile(credit: Credit): string | null {
  if (!credit.source.startsWith(FILE_PAGE)) return null;
  const encoded = credit.source.slice(FILE_PAGE.length);
  if (/[?#]/.test(encoded)) return null; // a name has these percent-encoded, so here it is over
  try {
    const name = decodeURIComponent(encoded).replaceAll('_', ' ');
    return isCommonsFile(name) ? name : null;
  } catch {
    return null; // a broken percent escape
  }
}

/** Not empty, at most COMMONS_FILE_MAX bytes, none of `# < > [ ] { } | / \` or a control character, no leading or trailing space, no underscore, no half of a surrogate pair, ends in .jpg .jpeg .png or .webp in any case. */
export function isCommonsFile(name: unknown): name is string {
  return (
    isShort(name, COMMONS_FILE_MAX) && // a unit is at least a byte
    !hasLoneSurrogate(name) &&
    PICTURE_EXTENSION.test(name) &&
    !NOT_IN_FILE.test(name) &&
    name.trim() === name &&
    new TextEncoder().encode(name).length <= COMMONS_FILE_MAX
  );
}

/**
 * The deck as it goes into a link. `wikiFiles` gives the Commons file of a stored Wikipedia picture by its media id.
 * `left` counts the cards whose picture stays behind: a photo, or a Wikipedia picture `wikiFiles` does not know.
 * Authors are dropped, so cards that only differed in who wrote them become one, with the first picture that can go.
 * `merged` is from `countMerged`.
 */
export function shareDeck(
  deck: Deck,
  wikiFiles: ReadonlyMap<string, string>,
): { shared: SharedDeck; left: number; merged: number } {
  const cards = new Map<string, SharedCard>();
  let left = 0;
  for (const card of deck.cards) {
    const media = card.media && shareMedia(card.media, wikiFiles);
    if (card.media && !media) left += 1;
    const text = wellFormed(card.text);
    const key = textKey(text);
    const kept = cards.get(key) ?? { text };
    cards.set(key, media && !kept.media ? { ...kept, media } : kept);
  }
  return {
    shared: { name: wellFormed(deck.name), style: deck.style, cards: [...cards.values()] },
    left,
    merged: countMerged(deck),
  };
}

/** How many cards of the deck have a text that another one has too. Of each such text one card is shared. */
export function countMerged(deck: Deck): number {
  const uses = new Map<string, number>();
  for (const { text } of deck.cards) {
    const key = textKey(wellFormed(text));
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  return [...uses.values()].reduce((sum, count) => (count > 1 ? sum + count : sum), 0);
}

function shareMedia(media: CardMedia, wikiFiles: ReadonlyMap<string, string>): SharedMedia | undefined {
  switch (media.kind) {
    case 'photo':
      return undefined;
    case 'wiki': {
      const file = wikiFiles.get(media.mediaId);
      return file === undefined ? undefined : { kind: 'wiki', file };
    }
    case 'preset':
    case 'gif':
      return { ...media };
  }
}

export function encodeShared(shared: SharedDeck): string {
  return JSON.stringify({
    n: shared.name,
    c: shared.cards.map(({ text, media }) => (media ? [text, refOf(media)] : text)),
    ...(shared.style === 'peragain' ? { s: 'p' } : {}),
  });
}

function refOf(media: SharedMedia): string {
  switch (media.kind) {
    case 'gif':
      return `${media.provider === 'klipy' ? 'k' : 'g'}:${media.id}`;
    case 'wiki':
      return `w:${media.file}`;
    case 'preset':
      return `p:${media.file.slice(0, -PRESET_EXTENSION.length)}`;
  }
}

/** null unless `json` is exactly what `encodeShared` writes for a deck that passes every check below. */
export function decodeShared(json: string): SharedDeck | null {
  const shared = readShared(parse(json));
  // Spaces between the values, another order of the keys or a key given twice do not show in what was parsed.
  return shared && encodeShared(shared) === json ? shared : null;
}

function readShared(value: unknown): SharedDeck | null {
  if (!isObject(value) || Array.isArray(value)) return null;
  if (!Object.keys(value).every((key) => key === 'n' || key === 'c' || key === 's')) return null;
  const { n: name, c: list, s: style } = value;
  if (!isClean(name, DECK_NAME_MAX, checkDeckName)) return null;
  if ('s' in value && style !== 'p') return null;
  if (!Array.isArray(list) || list.length < 1 || list.length > DECK_CARDS_MAX) return null;

  const cards: SharedCard[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const card = readCard(item);
    if (!card || seen.has(textKey(card.text))) return null;
    seen.add(textKey(card.text));
    cards.push(card);
  }
  return { name, style: style === 'p' ? 'peragain' : 'jelasin', cards };
}

function readCard(value: unknown): SharedCard | null {
  if (isClean(value, CARD_TEXT_MAX, checkCardText)) return { text: value };
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [text, ref]: unknown[] = value;
  if (!isClean(text, CARD_TEXT_MAX, checkCardText) || typeof ref !== 'string') return null;
  const media = readRef(ref);
  return media && { text, media };
}

function readRef(ref: string): SharedMedia | null {
  const rest = ref.slice(2);
  switch (ref.slice(0, 2)) {
    case 'k:':
      return readGif('klipy', rest);
    case 'g:':
      return readGif('giphy', rest);
    case 'w:':
      return isCommonsFile(rest) ? { kind: 'wiki', file: rest } : null;
    case 'p:': {
      const file = rest + PRESET_EXTENSION;
      return isShort(file, PRESET_UNITS_MAX) && PRESET_FILE.test(file) ? { kind: 'preset', file } : null;
    }
    default:
      return null;
  }
}

function readGif(provider: GifProvider, id: string): SharedMedia | null {
  return isShort(id, GIF_ID_UNITS_MAX) && isGifId(provider, id) ? { kind: 'gif', provider, id } : null;
}

export function sharedCounts(shared: SharedDeck): { cards: number; gifs: number; wiki: number; preset: number } {
  const count = (kind: SharedMedia['kind']) => shared.cards.filter(({ media }) => media?.kind === kind).length;
  return { cards: shared.cards.length, gifs: count('gif'), wiki: count('wiki'), preset: count('preset') };
}

/** The Commons files the deck names, each once, in card order. */
export function wikiFilesOf(shared: SharedDeck): string[] {
  const files = shared.cards.flatMap(({ media }) => (media?.kind === 'wiki' ? [media.file] : []));
  return [...new Set(files)];
}

/**
 * A deck of the player's own from a shared one. Each card gets an id from `newId`. A Wikipedia card gets the stored
 * picture `stored` has for its file, or none.
 */
export function receivedDeck(
  shared: SharedDeck,
  made: { id: string; name: string; now: number; newId: () => string },
  stored: ReadonlyMap<string, string>, // Commons file -> media id
): Deck {
  const cards = shared.cards.map(({ text, media }): Card => {
    const own = media && receiveMedia(media, stored);
    return { id: made.newId(), text, ...(own ? { media: own } : {}) };
  });
  return { id: made.id, name: made.name, style: shared.style, createdAt: made.now, updatedAt: made.now, cards };
}

function receiveMedia(media: SharedMedia, stored: ReadonlyMap<string, string>): CardMedia | undefined {
  if (media.kind !== 'wiki') return { ...media };
  const mediaId = stored.get(media.file);
  return mediaId === undefined ? undefined : { kind: 'wiki', mediaId };
}
