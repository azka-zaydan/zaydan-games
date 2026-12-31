import { isStored } from '../media/refs';
import type { Card, CardMedia, Deck, PlayStyle } from './types';
import { DECK_NAME_MAX, checkCardText, checkDeckName, isBlank, normalizeText, textKey, textLength } from './validate';

export const DECK_CARDS_MAX = 300;
export const PRESET_PREFIX = 'preset:';
export const OWN_PREFIX = 'deck:';

export function isPreset(deck: Deck): boolean {
  return deck.id.startsWith(PRESET_PREFIX);
}

export type CardError = 'empty' | 'too-long' | 'duplicate' | 'full';
export type NameError = 'empty' | 'too-long';
export type DeckEdit<E> = { ok: true; deck: Deck } | { ok: false; reason: E };

export function newDeck(id: string, name: string, style: PlayStyle, now: number): Deck {
  return { id, name, style, createdAt: now, updatedAt: now, cards: [] };
}

export function addCard(
  deck: Deck,
  card: { id: string; text: string; author?: string; media?: CardMedia },
  now: number,
): DeckEdit<CardError> {
  if (deck.cards.length >= DECK_CARDS_MAX) return { ok: false, reason: 'full' };
  const checked = checkCardText(card.text);
  if (!checked.ok) return checked;
  const author = normalizeText(card.author ?? '');
  const added: Card = {
    id: card.id,
    text: checked.text,
    ...(isBlank(author) ? {} : { author }),
    ...(card.media ? { media: card.media } : {}),
  };
  if (isDuplicate(deck.cards, added)) return { ok: false, reason: 'duplicate' };
  return { ok: true, deck: { ...deck, cards: [...deck.cards, added], updatedAt: now } };
}

export function changeCard(deck: Deck, cardId: string, text: string, now: number): DeckEdit<CardError> {
  const card = deck.cards.find((c) => c.id === cardId);
  if (!card) return { ok: true, deck };
  const checked = checkCardText(text);
  if (!checked.ok) return checked;
  if (checked.text === card.text) return { ok: true, deck };
  const changed: Card = { ...card, text: checked.text };
  const others = deck.cards.filter((c) => c !== card);
  if (isDuplicate(others, changed)) return { ok: false, reason: 'duplicate' };
  return { ok: true, deck: { ...deck, cards: deck.cards.map((c) => (c === card ? changed : c)), updatedAt: now } };
}

/** Puts `media` on the card, or takes its picture off with null. The same deck when nothing changes. */
export function setCardMedia(deck: Deck, cardId: string, media: CardMedia | null, now: number): Deck {
  const card = deck.cards.find((c) => c.id === cardId);
  if (!card || mediaKey(card.media) === mediaKey(media ?? undefined)) return deck;
  const { media: _, ...bare } = card;
  const changed: Card = media ? { ...bare, media } : bare;
  return { ...deck, cards: deck.cards.map((c) => (c === card ? changed : c)), updatedAt: now };
}

export function removeCard(deck: Deck, cardId: string, now: number): Deck {
  const cards = deck.cards.filter((c) => c.id !== cardId);
  return cards.length === deck.cards.length ? deck : { ...deck, cards, updatedAt: now };
}

export function renameDeck(deck: Deck, name: string, now: number): DeckEdit<NameError> {
  const checked = checkDeckName(name);
  if (!checked.ok) return checked;
  if (checked.text === deck.name) return { ok: true, deck };
  return { ok: true, deck: { ...deck, name: checked.text, updatedAt: now } };
}

export function restyleDeck(deck: Deck, style: PlayStyle, now: number): Deck {
  return style === deck.style ? deck : { ...deck, style, updatedAt: now };
}

/**
 * Replaces the cards and the play style of `deck` with those of `source`, each card under a new id and without an author.
 * A stored picture stays behind: two decks must not share one.
 */
export function copyCards(deck: Deck, source: Deck, newId: () => string, now: number): Deck {
  if (deck.cards.length === 0 && source.cards.length === 0 && deck.style === source.style) return deck;
  const cards = source.cards.map(
    ({ text, media }): Card => ({ id: newId(), text, ...(media && !isStored(media) ? { media } : {}) }),
  );
  return { ...deck, style: source.style, cards, updatedAt: now };
}

/**
 * `name`, or `name (2)`, `name (3)`... when taken; names are compared by `textKey`.
 * The result is at most `DECK_NAME_MAX` characters: the name is shortened to make it fit.
 */
export function uniqueName(name: string, taken: readonly string[]): string {
  const keys = new Set(taken.map(textKey));
  let candidate = fit(name, '');
  for (let n = 2; keys.has(textKey(candidate)); n++) candidate = fit(name, ` (${n})`);
  return candidate;
}

/** `name` plus `suffix`. When both do not fit in a deck name, the name is cut between two words and ends in "…". */
function fit(name: string, suffix: string): string {
  const room = DECK_NAME_MAX - textLength(suffix);
  if (textLength(name) <= room) return name + suffix;
  const points = [...name].slice(0, room);
  const space = points.lastIndexOf(' ');
  // Inside a word when little would be left before it, with room for the "…".
  const cut = points.slice(0, space >= room / 2 ? space : room - 1).join('');
  const base = cut.replace(/[\s…]+$/, ''); // the name can have been shortened before
  return `${base}…${suffix}`;
}

/** Equal for two media that show the same picture. */
function mediaKey(media: CardMedia | undefined): string {
  if (!media) return '';
  switch (media.kind) {
    case 'photo':
    case 'wiki':
      return `${media.kind}:${media.mediaId}`;
    case 'preset':
      return `${media.kind}:${media.file}`;
    case 'gif':
      return `${media.kind}:${media.provider}:${media.id}`;
  }
}

/** The same text by the same author; two authors may each write it. */
function isDuplicate(cards: readonly Card[], card: Card): boolean {
  const key = textKey(card.text);
  return cards.some((c) => c.author === card.author && textKey(c.text) === key);
}
