import { type Rng, shuffle } from './random';
import type { Card } from './types';

export const PREVIEW_MIN_CARDS = 2;
export const PREVIEW_MAX_CARDS = 5;
export const PREVIEW_MAX_CHARS = 64; // of card text: about a line and a half on a narrow phone

/** A few card texts that show what a deck holds: shuffled, whole cards only. */
export function previewCards(cards: readonly Card[], rng: Rng): string[] {
  const shown: string[] = [];
  let chars = 0;
  for (const { text } of shuffle(cards, rng)) {
    chars += text.length;
    if (shown.length === PREVIEW_MAX_CARDS) break;
    if (shown.length >= PREVIEW_MIN_CARDS && chars > PREVIEW_MAX_CHARS) break;
    shown.push(text);
  }
  return shown;
}
