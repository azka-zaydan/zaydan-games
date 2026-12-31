// Builders for tests. No production code imports this file.
import type { Vec3 } from './vector';

const RADIANS = Math.PI / 180;

export function landscapeUp(tiltDeg: number, side: 1 | -1 = 1): Vec3 {
  return [side * Math.cos(tiltDeg * RADIANS), 0, Math.sin(tiltDeg * RADIANS)];
}

// The beta and gamma a device reports in the pose `landscapeUp(tiltDeg, side)`. gamma only spans [-90, 90),
// so the poses past that range are reported with beta turned to 180.
export function landscapeAngles(tiltDeg: number, side: 1 | -1 = 1): { beta: number; gamma: number } {
  if (side === 1) return tiltDeg >= 0 ? { beta: 0, gamma: tiltDeg - 90 } : { beta: 180, gamma: 90 + tiltDeg };
  return tiltDeg > 0 ? { beta: 0, gamma: 90 - tiltDeg } : { beta: 180, gamma: -(90 + tiltDeg) };
}

export function portraitUp(tiltDeg: number): Vec3 {
  return [0, Math.cos(tiltDeg * RADIANS), Math.sin(tiltDeg * RADIANS)];
}

export interface TiltKey {
  t: number;
  tilt: number;
}

export function ramp(keys: readonly TiltKey[], hz: number): TiltKey[] {
  const first = keys[0];
  const last = keys[keys.length - 1];
  const samples: TiltKey[] = [];
  let segment = 0;
  for (let i = 0, t = first.t; t < last.t; i++, t = first.t + (i * 1000) / hz) {
    while (keys[segment + 1].t <= t) segment++;
    const from = keys[segment];
    const to = keys[segment + 1];
    samples.push({ t, tilt: from.tilt + ((to.tilt - from.tilt) * (t - from.t)) / (to.t - from.t) });
  }
  samples.push({ ...last });
  return samples;
}
