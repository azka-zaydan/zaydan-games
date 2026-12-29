import { describe, expect, it } from 'vitest';
import { largestFit } from './fit';

const upTo = (threshold: number) => (size: number) => size <= threshold;

describe('largestFit', () => {
  it('finds the largest size that fits', () => {
    expect(largestFit(12, 200, upTo(37))).toBe(37);
  });

  it('gives max when everything fits', () => {
    expect(largestFit(12, 200, () => true)).toBe(200);
  });

  it('gives min when nothing fits', () => {
    expect(largestFit(12, 200, () => false)).toBe(12);
  });

  it('gives the only size of an empty range', () => {
    expect(largestFit(20, 20, () => true)).toBe(20);
    expect(largestFit(20, 20, () => false)).toBe(20);
  });

  it('asks at most 9 times in [12, 200], wherever the answer is', () => {
    for (let threshold = 11; threshold <= 200; threshold++) {
      let calls = 0;
      const found = largestFit(12, 200, (size) => {
        calls++;
        return size <= threshold;
      });
      expect(found).toBe(Math.max(threshold, 12));
      expect(calls).toBeLessThanOrEqual(9);
    }
  });
});
