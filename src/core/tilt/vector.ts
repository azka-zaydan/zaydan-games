// "up" is the unit vector pointing away from the ground, in the device's own axes
// (x: to the right edge of the portrait screen, y: to the top edge, z: out of the screen).
export type Vec3 = readonly [number, number, number];

export const GRAVITY_ALPHA = 0.2;

const RADIANS = Math.PI / 180;
const MIN_GRAVITY_LENGTH = 1;
const MIN_AGREEMENT = 2;
const MIN_SIGN_SAMPLES = 10;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const scale = (v: Vec3, factor: number): Vec3 => [v[0] * factor, v[1] * factor, v[2] * factor];

export function orientationToUp(beta: number | null, gamma: number | null): Vec3 | null {
  if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const b = beta * RADIANS;
  const g = gamma * RADIANS;
  return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}

// sign is 1 where a phone lying face-up reports positive z, -1 where it reports negative z.
export function gravityToUp(x: number | null, y: number | null, z: number | null, sign: 1 | -1): Vec3 | null {
  if (x === null || y === null || z === null) return null;
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length < MIN_GRAVITY_LENGTH) return null;
  return scale([x, y, z], sign / length);
}

export function lowPass(previous: Vec3 | null, next: Vec3, alpha: number): Vec3 {
  if (previous === null) return next;
  const blend: Vec3 = [
    previous[0] + alpha * (next[0] - previous[0]),
    previous[1] + alpha * (next[1] - previous[1]),
    previous[2] + alpha * (next[2] - previous[2]),
  ];
  const length = Math.hypot(...blend);
  return length === 0 ? next : scale(blend, 1 / length);
}

// 0 with the screen vertical, positive leaning back to face the sky, negative facing the ground.
export function tiltDegrees(up: Vec3): number {
  return Math.asin(Math.min(1, Math.max(-1, up[2]))) / RADIANS;
}

export function gravitySign(pairs: readonly { up: Vec3; gravity: Vec3 }[]): 1 | -1 | null {
  const agreements = pairs.map(({ up, gravity }) => dot(up, gravity)).filter((d) => Math.abs(d) > MIN_AGREEMENT);
  if (agreements.length < MIN_SIGN_SAMPLES) return null;
  const balance = agreements.reduce((sum, d) => sum + Math.sign(d), 0);
  if (balance === 0) return null;
  return balance > 0 ? 1 : -1;
}
