import { expect, it } from 'vitest';
import { landscapeUp, portraitUp } from './test-support';
import { GRAVITY_ALPHA, gravitySign, gravityToUp, lowPass, orientationToUp, tiltDegrees, type Vec3 } from './vector';

const close = (actual: Vec3 | null, expected: Vec3) => {
  expect(actual).not.toBeNull();
  expected.forEach((value, i) => expect(actual?.[i]).toBeCloseTo(value, 3));
};

it('maps the textbook poses', () => {
  close(orientationToUp(0, 0), [0, 0, 1]);
  close(orientationToUp(90, 0), [0, 1, 0]);
  close(orientationToUp(0, -90), [1, 0, 0]);
  close(orientationToUp(0, 90), [-1, 0, 0]);
});
it('stays continuous through the landscape singularity', () => {
  expect(tiltDegrees(orientationToUp(0, -60)!)).toBeCloseTo(30, 3);
  expect(tiltDegrees(orientationToUp(180, 60)!)).toBeCloseTo(-30, 3);
  close(orientationToUp(180, 60), [0.866, 0, -0.5]);
});
it('always returns a unit vector', () => {
  for (let beta = -180; beta <= 180; beta += 15) {
    for (let gamma = -90; gamma <= 90; gamma += 15) {
      const up = orientationToUp(beta, gamma);
      expect(up).not.toBeNull();
      expect(Math.abs(Math.hypot(...(up ?? [0, 0, 0])) - 1)).toBeLessThan(1e-9);
    }
  }
});
it('rejects unusable readings', () => {
  for (const [b, g] of [[null, 0], [0, null], [NaN, 0], [0, Infinity]] as const) expect(orientationToUp(b, g)).toBeNull();
  expect(gravityToUp(0, 0, 0.5, 1)).toBeNull();
  expect(gravityToUp(null, 0, 9.8, 1)).toBeNull();
  expect(gravityToUp(0, null, 9.8, 1)).toBeNull();
  expect(gravityToUp(0, 0, null, 1)).toBeNull();
  expect(gravityToUp(NaN, 0, 9.8, 1)).toBeNull();
});
it('reads gravity with either sign convention', () => {
  close(gravityToUp(0, 0, 9.81, 1), [0, 0, 1]);
  close(gravityToUp(0, 0, -9.81, -1), [0, 0, 1]);
  close(gravityToUp(-9.81, 0, 0, -1), [1, 0, 0]);
});
it('smooths toward the new reading and stays unit length', () => {
  expect(GRAVITY_ALPHA).toBe(0.2);
  expect(lowPass(null, [0, 1, 0], 0.2)).toEqual([0, 1, 0]);
  close(lowPass([1, 0, 0], [0, 1, 0], 0.2), [0.9701, 0.2425, 0]);
});
it('takes the new reading when the blend cancels out', () => {
  expect(lowPass([1, 0, 0], [-1, 0, 0], 0.5)).toEqual([-1, 0, 0]);
});
it('clamps before asin', () => {
  expect(tiltDegrees([0, 0, 1.0000001])).toBeCloseTo(90, 6);
  expect(tiltDegrees([0, 0, -1.0000001])).toBeCloseTo(-90, 6);
});
it('finds the gravity sign by majority', () => {
  const up: Vec3 = [0, 0, 1];
  const same = { up, gravity: [0, 0, 9.8] as Vec3 };
  const opposite = { up, gravity: [0, 0, -9.8] as Vec3 };
  expect(gravitySign(Array(200).fill(opposite))).toBe(-1);
  expect(gravitySign([...Array(196).fill(same), ...Array(4).fill(opposite)])).toBe(1);
  expect(gravitySign(Array(9).fill(same))).toBeNull();
  expect(gravitySign(Array(10).fill(same))).toBe(1);
  expect(gravitySign([...Array(10).fill(same), ...Array(10).fill(opposite)])).toBeNull();
  expect(gravitySign(Array(50).fill({ up, gravity: [9.8, 0, 0.1] as Vec3 }))).toBeNull();
  expect(gravitySign(Array(50).fill({ up, gravity: [0, 0, 2] as Vec3 }))).toBeNull();
});
it('builds synthetic poses that read back the requested tilt', () => {
  close(landscapeUp(0), [1, 0, 0]);
  close(landscapeUp(0, -1), [-1, 0, 0]);
  close(portraitUp(0), [0, 1, 0]);
  expect(tiltDegrees(landscapeUp(-35, -1))).toBeCloseTo(-35, 6);
  expect(tiltDegrees(portraitUp(20))).toBeCloseTo(20, 6);
});
