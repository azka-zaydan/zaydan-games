// @vitest-environment node
import { expect, it } from 'vitest';
import { randomId, randomSeed } from './random';

it('draws an unsigned 32-bit seed', () => {
  const seed = randomSeed();
  expect(Number.isInteger(seed)).toBe(true);
  expect(seed).toBeGreaterThanOrEqual(0);
  expect(seed).toBeLessThan(2 ** 32);
});
it('draws a new non-empty id each time', () => {
  const ids = [randomId(), randomId()];
  expect(ids[0]).not.toBe('');
  expect(ids[1]).not.toBe('');
  expect(ids[0]).not.toBe(ids[1]);
});
