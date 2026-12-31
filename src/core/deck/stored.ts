import { isGifId } from '../media/gif';
import { PRESET_FILE } from '../media/refs';
import { DECK_CARDS_MAX, PRESET_PREFIX } from './edit';
import type { Card, CardMedia, Deck } from './types';
import { CARD_TEXT_MAX, DECK_NAME_MAX, isBlank, normalizeText, textLength } from './validate';

type Fields = Record<string, unknown>;

/** A deck as storage gave it back, cleaned; null when it cannot be one. */
export function sanitizeDeck(value: unknown): Deck | null {
  if (!isObject(value)) return null;
  const { id, name, style, createdAt, updatedAt, cards } = value;
  if (!isId(id) || id.startsWith(PRESET_PREFIX) || typeof name !== 'string') return null;
  const cleanName = storedText(name, DECK_NAME_MAX);
  if (cleanName === null) return null;
  return {
    id,
    name: cleanName,
    style: style === 'peragain' ? 'peragain' : 'jelasin',
    createdAt: time(createdAt),
    updatedAt: time(updatedAt),
    cards: Array.isArray(cards) ? sanitizeCards(cards) : [],
  };
}

function sanitizeCards(values: readonly unknown[]): Card[] {
  const cards: Card[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (cards.length === DECK_CARDS_MAX) break;
    if (!isObject(value)) continue;
    const { id, text, author, media } = value;
    if (!isId(id) || seen.has(id) || typeof text !== 'string') continue;
    const cleanText = storedText(text, CARD_TEXT_MAX);
    if (cleanText === null) continue;
    const card: Card = { id, text: cleanText };
    const cleanAuthor = typeof author === 'string' ? normalizeText(author) : '';
    if (!isBlank(cleanAuthor)) card.author = cleanAuthor;
    const cleanMedia = sanitizeMedia(media);
    if (cleanMedia) card.media = cleanMedia;
    seen.add(id);
    cards.push(card);
  }
  return cards;
}

/** A copy of `value` when it has exactly the fields of one media kind. */
export function sanitizeMedia(value: unknown): CardMedia | null {
  if (!isObject(value)) return null;
  const { kind, mediaId, file, provider, id } = value;
  const fields = Object.keys(value).length;
  if ((kind === 'photo' || kind === 'wiki') && isId(mediaId) && fields === 2) return { kind, mediaId };
  if (kind === 'preset' && typeof file === 'string' && PRESET_FILE.test(file) && fields === 2) return { kind, file };
  if (kind === 'gif' && (provider === 'klipy' || provider === 'giphy') && isGifId(provider, id) && fields === 3) {
    return { kind, provider, id };
  }
  return null;
}

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null;
}

/**
 * The normalized text; null when nothing is left of it or it is too long. One of only invisible characters is kept:
 * not all of them were refused when it was stored, and without it the deck or the picture of the card would be lost.
 */
function storedText(raw: string, max: number): string | null {
  const text = normalizeText(raw);
  return text === '' || textLength(text) > max ? null : text;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function time(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
