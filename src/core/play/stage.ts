import type { Side } from '../tilt/engine';

export type Rotation = 'none' | 'right-up' | 'left-up';

// Which way to turn the landscape stage on a screen that stays in portrait.
export function stageRotation(input: {
  portrait: boolean;
  rotatable: boolean;
  side: Side | null;
  flipped: boolean;
}): Rotation {
  const { portrait, rotatable, side, flipped } = input;
  if (!portrait || !rotatable) return 'none';
  const rotation = side ?? 'right-up';
  if (!flipped) return rotation;
  return rotation === 'right-up' ? 'left-up' : 'right-up';
}

/** Where a picture goes: next to the text, or over it on a stage that is higher than it is wide. */
export type Layout = 'beside' | 'stacked';

// A turned stage is landscape on an upright screen.
export function stageLayout(input: { portrait: boolean; rotation: Rotation }): Layout {
  return input.portrait && input.rotation === 'none' ? 'stacked' : 'beside';
}

// A flip by hand corrects what is known at that moment. One made before the sensor has told the side corrects
// a guess, so it stops counting once the side is known.
export type Flip = 'none' | 'of-guess' | 'of-side';

export function isFlipped(flip: Flip, side: Side | null): boolean {
  return flip === (side === null ? 'of-guess' : 'of-side');
}

export function toggleFlip(flip: Flip, side: Side | null): Flip {
  if (isFlipped(flip, side)) return 'none';
  return side === null ? 'of-guess' : 'of-side';
}
