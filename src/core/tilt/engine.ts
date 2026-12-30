import { REARM_DEG, TRIGGER_START, stepTrigger, type Thresholds, type TiltDirection, type TriggerState } from './trigger';
import { tiltDegrees, type Vec3 } from './vector';

export type Side = 'right-up' | 'left-up';

export const NEUTRAL_WINDOW_MS = 1500;
export const NEUTRAL_MIN = -35;
export const NEUTRAL_MAX = 45;
export const NEUTRAL_DEFAULT = 10;
export const CALIBRATE_MIN_SPAN_MS = 1200;
export const SETTLE_WINDOW_MS = 600;
export const SETTLE_MIN_SPAN_MS = 500;
export const STEADY_SPREAD_DEG = 10; // most the tilt may vary while the phone counts as held still
export const POSE_MAX_TILT = 35; // the screen is upright while it leans less than this either way, or is near neutral
export const POSE_MIN_SIDE = 0.6; // and while more than this much of "up" runs along the x axis (landscape)
export const SIDE_MIN = 0.5; // the x axis must carry more than this much of "up" to tell which edge is up
export const SIDE_FREEZE = 0.75; // from this much of "up" along the z axis, the known side is kept
export const STALE_MS = 1500; // the sensor counts as lost after a longer silence

interface Sample {
  readonly t: number;
  readonly tilt: number;
  readonly measurable: boolean; // landscape, at a tilt that neutral may have
}

// `base`: the phone has been seated anew. `drift`: the same seating is measured again.
export type CalibrateAs = 'base' | 'drift';

export interface TiltState {
  readonly samples: readonly Sample[];
  readonly neutral: number;
  readonly base: number | null; // the neutral this seating started from; null until one is measured
  readonly calibrated: boolean; // a calibration has been asked for
  readonly settled: boolean; // neutral was measured on a steady phone and still holds
  readonly trigger: TriggerState;
  readonly side: Side | null;
  readonly tilt: number | null;
  readonly upright: boolean; // as on a forehead: screen near vertical, or near a measured neutral
  readonly lastT: number | null;
}

export function createTilt(): TiltState {
  return {
    samples: [],
    neutral: NEUTRAL_DEFAULT,
    base: null,
    calibrated: false,
    settled: false,
    trigger: TRIGGER_START,
    side: null,
    tilt: null,
    upright: false,
    lastT: null,
  };
}

const since = (samples: readonly Sample[], from: number) => samples.filter((sample) => sample.t > from);

// The mean tilt after `from`, or null unless the phone was measurable and held still for at least `minSpan`.
function steadyNeutral(samples: readonly Sample[], from: number, minSpan: number): number | null {
  const held = since(samples, from);
  const first = held.at(0);
  const last = held.at(-1);
  if (!first || !last || last.t - first.t < minSpan || !held.every((sample) => sample.measurable)) return null;
  const tilts = held.map((sample) => sample.tilt);
  if (Math.max(...tilts) - Math.min(...tilts) > STEADY_SPREAD_DEG) return null;
  const mean = tilts.reduce((sum, tilt) => sum + tilt, 0) / tilts.length;
  return Math.min(NEUTRAL_MAX, Math.max(NEUTRAL_MIN, mean));
}

const settledNeutral = (samples: readonly Sample[], now: number) =>
  steadyNeutral(samples, now - SETTLE_WINDOW_MS, SETTLE_MIN_SPAN_MS);

// The side is only read while the x axis clearly points up or down, so a nod cannot flip it.
function sideOf(up: Vec3, previous: Side | null): Side | null {
  if (Math.abs(up[2]) >= SIDE_FREEZE || Math.abs(up[0]) <= SIDE_MIN) return previous;
  return up[0] > 0 ? 'right-up' : 'left-up';
}

const isLandscape = (up: Vec3) => Math.abs(up[0]) > POSE_MIN_SIDE;

// Before the first calibration a steady phone may just be in the hand, so its neutral does not widen the pose.
function isUpright(up: Vec3, state: TiltState): boolean {
  const isNearVertical = Math.abs(tiltDegrees(up)) < POSE_MAX_TILT;
  return isLandscape(up) && (isNearVertical || (state.calibrated && nearNeutral(state)));
}

export function feed(
  state: TiltState,
  t: number,
  up: Vec3 | null,
  thresholds: Thresholds,
): { state: TiltState; fired: TiltDirection | null } {
  if (up === null || !up.every(Number.isFinite) || !Number.isFinite(t)) return { state, fired: null };
  if (state.lastT !== null && t < state.lastT) return { state, fired: null };
  const tilt = tiltDegrees(up);
  const measurable = isLandscape(up) && tilt >= NEUTRAL_MIN && tilt <= NEUTRAL_MAX;
  const samples = since([...state.samples, { t, tilt, measurable }], t - NEUTRAL_WINDOW_MS);
  const next = { ...state, samples, side: sideOf(up, state.side), tilt, lastT: t };
  // Without a measured neutral a tilt means nothing yet, so the trigger waits for one.
  if (!state.settled) {
    const measured = settle(next, settledNeutral(samples, t));
    return { state: { ...measured, upright: isUpright(up, measured) }, fired: null };
  }
  // What the trigger saw before a silence says nothing about the movement now.
  const trigger = isLive(state, t) ? state.trigger : TRIGGER_START;
  const step = stepTrigger(trigger, t, tilt - state.neutral, thresholds);
  return { state: { ...next, upright: isUpright(up, next), trigger: step.state }, fired: step.fired };
}

export function calibrate(state: TiltState, now: number, as: CalibrateAs): TiltState {
  const { samples } = state;
  const measured = steadyNeutral(samples, now - NEUTRAL_WINDOW_MS, CALIBRATE_MIN_SPAN_MS);
  // A restless forehead that is still near its neutral has not moved: the old measurement holds.
  const kept = nearNeutral(state) ? state.neutral : null;
  const base = as === 'base' ? null : state.base;
  return settle({ ...state, calibrated: true, base }, measured ?? settledNeutral(samples, now) ?? kept);
}

// Takes a neutral that holds, or leaves the old number unsettled when there is none. The first one that holds after
// the base was forgotten is the new base.
function settle(state: TiltState, measured: number | null): TiltState {
  return {
    ...state,
    neutral: measured ?? state.neutral,
    base: state.base ?? measured,
    settled: measured !== null,
    trigger: TRIGGER_START,
  };
}

export function relative(state: TiltState): number | null {
  return state.tilt === null ? null : state.tilt - state.neutral;
}

export function nearNeutral(state: TiltState): boolean {
  const rel = relative(state);
  return state.settled && rel !== null && Math.abs(rel) <= REARM_DEG;
}

/** Within REARM_DEG of the base. False without a base or a reading. */
export function nearBase({ tilt, base }: TiltState): boolean {
  return tilt !== null && base !== null && Math.abs(tilt - base) <= REARM_DEG;
}

export function isLive(state: TiltState, now: number): boolean {
  return state.lastT !== null && now - state.lastT <= STALE_MS;
}
