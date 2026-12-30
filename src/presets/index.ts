import type { Deck } from '../core/deck/types';
import type { Credit } from '../core/media/types';
import { PRESET_DECKS } from './decks';
import { attachPhotos, creditOf, listCredits, sanitizePhotoTable } from './photo-table';
import photos from './photos.json' with { type: 'json' };

const TABLE = sanitizePhotoTable(photos);

/** The built-in decks with their pictures, in the order they are shown. */
export const PRESETS: readonly Deck[] = PRESET_DECKS.map((deck) => attachPhotos(deck, TABLE));

/** Who made a built-in picture and under which terms, by its file. */
export function presetCredit(file: string): Credit | null {
  return creditOf(TABLE, file);
}

export const PRESET_CREDITS = listCredits(TABLE, PRESET_DECKS);
