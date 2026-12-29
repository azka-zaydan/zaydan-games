import { REARM_DEG, TRIGGER_START, stepTrigger, type Thresholds, type TiltDirection, type TriggerState } from './trigger';
import { tiltDegrees, type Vec3 } from './vector';

export type Side = 'right-up' | 'left-up';

export const NEUTRAL_WINDOW_MS = 1500;
export const NEUTRAL_MIN = -35;
export const NEUTRAL_MAX = 45;
export const NEUTRAL_DEFAULT = 10;
export const POSE_MAX_TILT = 35;
export const POSE_MIN_SIDE = 0.6;
export const SIDE_MIN = 0.5;
export const SIDE_FREEZE = 0.75;
export const STALE_MS = 1500;

export interface TiltState {
  readonly samples: readonly { t: number; tilt: number }[];
  readonly neutral: number;
  readonly trigger: TriggerState;
  readonly side: Side | null;
  readonly tilt: number | null;
  readonly upright: boolean;
  readonly lastT: number | null;
}

export function createTilt(): TiltState {
  return {
    samples: [],
    neutral: NEUTRAL_DEFAULT,
    trigger: TRIGGER_START,
    side: null,
    tilt: null,
    upright: false,
    lastT: null,
  };
}

const recent = (samples: TiltState['samples'], now: number) =>
  samples.filter((sample) => sample.t > now - NEUTRAL_WINDOW_MS);

// The side is only read while the x axis clearly points up or down, so a nod cannot flip it.
function sideOf(up: Vec3, previous: Side | null): Side | null {
  if (Math.abs(up[2]) >= SIDE_FREEZE || Math.abs(up[0]) <= SIDE_MIN) return previous;
  return up[0] > 0 ? 'right-up' : 'left-up';
}

export function feed(
  state: TiltState,
  t: number,
  up: Vec3 | null,
  thresholds: Thresholds,
): { state: TiltState; fired: TiltDirection | null } {
  if (up === null || !Number.isFinite(t) || (state.lastT !== null && t < state.lastT)) return { state, fired: null };
  const tilt = tiltDegrees(up);
  const step = stepTrigger(state.trigger, t, tilt - state.neutral, thresholds);
  return {
    state: {
      samples: recent([...state.samples, { t, tilt }], t),
      neutral: state.neutral,
      trigger: step.state,
      side: sideOf(up, state.side),
      tilt,
      upright: Math.abs(tilt) < POSE_MAX_TILT && Math.abs(up[0]) > POSE_MIN_SIDE,
      lastT: t,
    },
    fired: step.fired,
  };
}

export function calibrate(state: TiltState, now: number): TiltState {
  const latest = recent(state.samples, now);
  const mean = latest.reduce((sum, sample) => sum + sample.tilt, 0) / latest.length;
  const neutral = latest.length === 0 ? NEUTRAL_DEFAULT : Math.min(NEUTRAL_MAX, Math.max(NEUTRAL_MIN, mean));
  return { ...state, neutral, trigger: TRIGGER_START };
}

export function relative(state: TiltState): number | null {
  return state.tilt === null ? null : state.tilt - state.neutral;
}

export function nearNeutral(state: TiltState): boolean {
  const rel = relative(state);
  return rel !== null && Math.abs(rel) <= REARM_DEG;
}

export function isLive(state: TiltState, now: number): boolean {
  return state.lastT !== null && now - state.lastT <= STALE_MS;
}
