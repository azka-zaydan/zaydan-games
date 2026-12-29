import { describe, expect, it } from 'vitest';
import type { Side } from '../tilt/engine';
import { stageRotation } from './stage';

const sides: (Side | null)[] = [null, 'right-up', 'left-up'];
const flags = [false, true];

describe('stageRotation', () => {
  it.each([
    [null, false, 'right-up'],
    [null, true, 'left-up'],
    ['right-up', false, 'right-up'],
    ['right-up', true, 'left-up'],
    ['left-up', false, 'left-up'],
    ['left-up', true, 'right-up'],
  ] as const)('turns a rotatable portrait stage: side %s, flipped %s gives %s', (side, flipped, rotation) => {
    expect(stageRotation({ portrait: true, rotatable: true, side, flipped })).toBe(rotation);
  });

  it.each([
    [false, false],
    [false, true],
    [true, false],
  ])('leaves the stage alone when portrait is %s and rotatable is %s', (portrait, rotatable) => {
    for (const side of sides) {
      for (const flipped of flags) {
        expect(stageRotation({ portrait, rotatable, side, flipped })).toBe('none');
      }
    }
  });
});
