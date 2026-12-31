import type { CardMedia, Deck } from '../deck/types';
import { gifKey } from './gif';

/** One folder and one webp file, so a stored name can never point anywhere else. */
export const PRESET_FILE = /^[a-z0-9-]+\/[a-z0-9-]+\.webp$/;

/** Whether the picture itself is kept in storage, under `mediaId`. */
export function isStored(media: CardMedia): media is { kind: 'photo' | 'wiki'; mediaId: string } {
  return media.kind === 'photo' || media.kind === 'wiki';
}

/** The same for two media exactly when they show the same picture. */
export function mediaKey(media: CardMedia): string {
  if (isStored(media)) return `stored:${media.mediaId}`;
  return media.kind === 'preset' ? `preset:${media.file}` : gifKey(media);
}

/** The ids of stored pictures the deck's cards point at, each once. */
export function mediaIds(deck: Deck): string[] {
  const ids = new Set<string>();
  for (const { media } of deck.cards) {
    if (media && isStored(media)) ids.add(media.mediaId);
  }
  return [...ids];
}

/** Those of `ids` that no deck in `decks` points at. */
export function unreferenced(ids: readonly string[], decks: readonly Deck[]): string[] {
  const used = new Set(decks.flatMap(mediaIds));
  return ids.filter((id) => !used.has(id));
}

/** Where a built-in picture is served. */
export function presetUrl(file: string): string {
  return `/preset-img/${file}`;
}
