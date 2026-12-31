import { PRESET_PREFIX } from '../core/deck/edit';
import type { Deck, PlayStyle } from '../core/deck/types';
import { textKey } from '../core/deck/validate';

/** Ids come from the slug and the card text, so they stay the same when cards are added or reordered. */
export function definePreset(slug: string, name: string, style: PlayStyle, texts: readonly string[]): Deck {
  const id = PRESET_PREFIX + slug;
  return {
    id,
    name,
    style,
    createdAt: 0,
    updatedAt: 0,
    cards: texts.map((text) => ({ id: `${id}:${textKey(text)}`, text })),
  };
}
