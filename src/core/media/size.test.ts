import { describe, expect, it } from 'vitest';
import { PHOTO_MAX_PIXELS, PHOTO_MAX_SIDE, fitWithin } from './size';

describe('fitWithin', () => {
  it('has the limits of a photo', () => {
    expect([PHOTO_MAX_SIDE, PHOTO_MAX_PIXELS]).toEqual([1280, 100_000_000]);
  });
  it.each<[number, number, number, number]>([
    [4000, 3000, 1280, 960],
    [3000, 4000, 960, 1280],
    [800, 600, 800, 600],
    [10000, 1, 1280, 1],
    [1, 10000, 1, 1280],
  ])('fits %i by %i into %i by %i', (width, height, fitWidth, fitHeight) => {
    expect(fitWithin(width, height, 1280)).toEqual({ width: fitWidth, height: fitHeight });
  });
});
