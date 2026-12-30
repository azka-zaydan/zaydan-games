import { expect, it } from 'vitest';
import { createRng, randomId, randomSeed, shuffle, type Rng } from './random';

const take = (rng: Rng, count: number) => Array.from({ length: count }, () => rng());
const range = (length: number) => Array.from({ length }, (_, i) => i);

it('gives the same numbers for the same seed', () => {
  expect(take(createRng(42), 20)).toEqual(take(createRng(42), 20));
});
it('gives different numbers for different seeds', () => {
  expect(take(createRng(1), 20)).not.toEqual(take(createRng(2), 20));
});
it('follows the mulberry32 sequence', () => {
  expect(take(createRng(1), 3)).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
});
it('stays within [0, 1)', () => {
  for (const n of take(createRng(3), 1000)) {
    expect(n).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThan(1);
  }
});
it('swaps from the last index down', () => {
  expect(shuffle([1, 2, 3, 4], () => 0)).toEqual([2, 3, 4, 1]);
});
it('picks each swap partner from the unshuffled part only', () => {
  expect(shuffle([1, 2, 3, 4], () => 0.5)).toEqual([1, 4, 2, 3]);
  expect(shuffle([1, 2, 3, 4], () => 0.7)).toEqual([1, 2, 4, 3]);
});
it('returns a permutation and leaves the input untouched', () => {
  const input = Object.freeze(range(50));
  const result = shuffle(input, createRng(5));
  expect(input).toEqual(range(50));
  expect(result).not.toEqual(input);
  expect([...result].sort((a, b) => a - b)).toEqual(range(50));
});
it('handles empty and single-item lists', () => {
  expect(shuffle([], createRng(1))).toEqual([]);
  expect(shuffle(['only'], createRng(1))).toEqual(['only']);
});
it('gives the same order for the same seed', () => {
  expect(shuffle(range(50), createRng(9))).toEqual(shuffle(range(50), createRng(9)));
});
it('reaches every order about equally often', () => {
  const counts = new Map<string, number>();
  for (let seed = 0; seed < 6000; seed++) {
    const order = shuffle([0, 1, 2], createRng(seed)).join('');
    counts.set(order, (counts.get(order) ?? 0) + 1);
  }
  expect([...counts.keys()].sort()).toEqual(['012', '021', '102', '120', '201', '210']);
  for (const count of counts.values()) {
    expect(count).toBeGreaterThanOrEqual(850);
    expect(count).toBeLessThanOrEqual(1150);
  }
});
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
