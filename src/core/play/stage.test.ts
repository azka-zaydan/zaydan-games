import { describe, expect, it } from 'vitest';
import type { Side } from '../tilt/engine';
import { isFlipped, stageLayout, stageRotation, toggleFlip, type Flip } from './stage';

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

describe('stageLayout', () => {
  it('puts the picture over the text in an upright window that cannot be turned', () => {
    const rotation = stageRotation({ portrait: true, rotatable: false, side: null, flipped: false });
    expect(stageLayout({ portrait: true, rotation })).toBe('stacked');
  });

  it.each([
    [false, 'none'],
    [true, 'right-up'],
    [true, 'left-up'],
  ] as const)('puts it beside the text when portrait is %s and the stage is turned %s', (portrait, rotation) => {
    expect(stageLayout({ portrait, rotation })).toBe('beside');
  });
});

describe('flipping by hand', () => {
  const rotation = (flip: Flip, side: Side | null) =>
    stageRotation({ portrait: true, rotatable: true, side, flipped: isFlipped(flip, side) });

  it('turns the stage over and back', () => {
    for (const side of sides) {
      const once = toggleFlip('none', side);
      expect(isFlipped(once, side)).toBe(true);
      expect(isFlipped(toggleFlip(once, side), side)).toBe(false);
    }
  });

  it('gives way to the sensor when it was made before the side was known', () => {
    const flip = toggleFlip('none', null);
    expect(rotation(flip, null)).toBe('left-up');
    expect(rotation(flip, 'left-up')).toBe('left-up');
    expect(rotation(flip, 'right-up')).toBe('right-up');
  });

  it('works on the first press after it gave way', () => {
    const flip = toggleFlip(toggleFlip('none', null), 'left-up');
    expect(rotation(flip, 'left-up')).toBe('right-up');
  });

  it('persists when it was made with the side known', () => {
    const flip = toggleFlip('none', 'left-up');
    expect(rotation(flip, 'left-up')).toBe('right-up');
    expect(rotation(flip, 'right-up')).toBe('left-up');
  });
});
