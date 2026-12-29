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
