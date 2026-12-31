// Helpers shared by tests. No production code imports this file.
import type { PileCard } from './deck/types';
import type { TiltKey } from './tilt/test-support';
import type { TiltDirection } from './tilt/trigger';

export const card = (key: string, authors: readonly string[] = []): PileCard => ({
  key,
  text: key,
  style: 'jelasin',
  authors,
});

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

export const keys = (...pairs: [t: number, tilt: number][]): TiltKey[] => pairs.map(([t, tilt]) => ({ t, tilt }));

export const directions = (fires: readonly { direction: TiltDirection }[]) => fires.map((fire) => fire.direction);
