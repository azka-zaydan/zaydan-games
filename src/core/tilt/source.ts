// Turns raw orientation and motion samples into an "up" vector. Orientation is the source while it keeps
// arriving. Motion takes over when it stops, and is compared with it meanwhile to learn which sign the
// device reports gravity with.
import { GRAVITY_ALPHA, gravitySign, gravityToUp, lowPass, orientationToUp, type Vec3 } from './vector';

export const ORIENTATION_FRESH_MS = 300; // an orientation sample this recent is the source of truth
export const SIGN_PAIRS_MAX = 200;

export interface SourceState {
  readonly orientation: { readonly up: Vec3; readonly t: number } | null;
  readonly gravity: Vec3 | null; // smoothed direction of the motion readings, before the sign is applied
  readonly pairs: readonly { readonly up: Vec3; readonly gravity: Vec3 }[];
  readonly sign: 1 | -1;
  readonly signKnown: boolean;
}

type Sampled = { state: SourceState; up: Vec3 | null };

export function createSource(defaultSign: 1 | -1): SourceState {
  return { orientation: null, gravity: null, pairs: [], sign: defaultSign, signKnown: false };
}

export function orientationSample(state: SourceState, t: number, beta: number | null, gamma: number | null): Sampled {
  const up = orientationToUp(beta, gamma);
  if (up === null) return { state, up: null };
  return { state: { ...state, orientation: { up, t } }, up };
}

// Adds one reading taken alongside a known "up", until there are enough of them to tell the sign.
function learnSign(state: SourceState, up: Vec3, reading: Vec3): SourceState {
  if (state.signKnown || state.pairs.length >= SIGN_PAIRS_MAX) return state;
  const pairs = [...state.pairs, { up, gravity: reading }];
  const sign = gravitySign(pairs);
  return sign === null ? { ...state, pairs } : { ...state, pairs: [], sign, signKnown: true };
}

export function motionSample(
  state: SourceState,
  t: number,
  x: number | null,
  y: number | null,
  z: number | null,
): Sampled {
  if (x === null || y === null || z === null) return { state, up: null };
  const direction = gravityToUp(x, y, z, 1);
  if (direction === null) return { state, up: null };
  const gravity = lowPass(state.gravity, direction, GRAVITY_ALPHA);
  const next = { ...state, gravity };
  const { orientation, sign } = state;
  if (orientation !== null && t - orientation.t <= ORIENTATION_FRESH_MS) {
    return { state: learnSign(next, orientation.up, [x, y, z]), up: null };
  }
  return { state: next, up: [gravity[0] * sign, gravity[1] * sign, gravity[2] * sign] };
}
