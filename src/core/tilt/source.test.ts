import { expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { createSource, motionSample, orientationSample, SIGN_PAIRS_MAX, type SourceState } from './source';
import type { Vec3 } from './vector';

const close = (actual: Vec3 | null, expected: Vec3) => {
  expect(actual).not.toBeNull();
  expected.forEach((value, i) => expect(actual?.[i]).toBeCloseTo(value, 3));
};

const orient = (state: SourceState, t: number, beta: number | null, gamma: number | null) =>
  orientationSample(deepFreeze(state), t, beta, gamma);

const move = (state: SourceState, t: number, x: number | null, y: number | null, z: number | null) =>
  motionSample(deepFreeze(state), t, x, y, z);

// Rounds 16 ms apart, each an orientation with the right edge up and then the same motion reading.
function rounds(count: number, reading: Vec3): SourceState {
  let state = createSource(1);
  for (let i = 0; i < count; i++) {
    state = orient(state, i * 16, 0, -90).state;
    state = move(state, i * 16, ...reading).state;
  }
  return state;
}

it('returns and records an orientation sample', () => {
  const { state, up } = orient(createSource(1), 0, 0, -90);
  close(up, [1, 0, 0]);
  expect(state.orientation).toEqual({ up, t: 0 });
});
it('ignores an unusable orientation sample', () => {
  const start = createSource(1);
  for (const beta of [null, NaN]) {
    const sample = orient(start, 0, beta, 10);
    expect(sample.up).toBeNull();
    expect(sample.state).toBe(start);
  }
});
it('keeps motion silent while orientation is fresh', () => {
  const { state } = orient(createSource(1), 0, 0, -90);
  expect(move(state, 300, 9.81, 0, 0).up).toBeNull();
  close(move(state, 301, 9.81, 0, 0).up, [1, 0, 0]);
});
it('reads motion alone with the default sign', () => {
  close(move(createSource(1), 0, 9.81, 0, 0).up, [1, 0, 0]);
  close(move(createSource(-1), 0, 9.81, 0, 0).up, [-1, 0, 0]);
});
it('measures the sign against orientation', () => {
  const state = rounds(10, [-9.81, 0, 0]);
  expect(state.sign).toBe(-1);
  expect(state.signKnown).toBe(true);
  expect(state.pairs).toEqual([]);
  close(move(state, 9 * 16 + 400, -9.81, 0, 0).up, [1, 0, 0]);
});
it('decides nothing from readings that barely agree with orientation', () => {
  const state = rounds(20, [0, 9.81, 0]);
  expect(state.signKnown).toBe(false);
  expect(state.sign).toBe(1);
});
it('bounds the pairs it keeps', () => {
  expect(rounds(300, [0, 9.81, 0]).pairs).toHaveLength(SIGN_PAIRS_MAX);
});
it('smooths motion readings', () => {
  let state = createSource(1);
  for (let i = 0; i < 20; i++) state = move(state, i * 16, 9.81, 0, 0).state;
  expect(move(state, 20 * 16, 0, 9.81, 0).up?.[0]).toBeGreaterThan(0.9);
});
it('ignores an unusable motion sample', () => {
  const start = createSource(1);
  for (const [x, y, z] of [[null, 0, 0], [NaN, 0, 0], [0.2, 0.2, 0.2]] as const) {
    const sample = move(start, 0, x, y, z);
    expect(sample.up).toBeNull();
    expect(sample.state).toBe(start);
  }
});
