import { expect, it } from 'vitest';
import {
  NEUTRAL_DEFAULT,
  NEUTRAL_MAX,
  NEUTRAL_MIN,
  NEUTRAL_WINDOW_MS,
  POSE_MAX_TILT,
  POSE_MIN_SIDE,
  SIDE_FREEZE,
  SIDE_MIN,
  STALE_MS,
  calibrate,
  createTilt,
  feed,
  isLive,
  nearNeutral,
  relative,
  type TiltState,
} from './engine';
import { landscapeUp, portraitUp, ramp, type TiltKey } from './synthetic';
import { THRESHOLDS, TRIGGER_START, type TiltDirection } from './trigger';
import type { Vec3 } from './vector';

const keys = (...pairs: [t: number, tilt: number][]): TiltKey[] => pairs.map(([t, tilt]) => ({ t, tilt }));

const run = (
  start: TiltState,
  samples: readonly TiltKey[],
  toUp: (tilt: number) => Vec3,
  thresholds = THRESHOLDS.normal,
) => {
  let state = start;
  const fires: { t: number; direction: TiltDirection }[] = [];
  for (const { t, tilt } of samples) {
    const step = feed(state, t, toUp(tilt), thresholds);
    state = step.state;
    if (step.fired) fires.push({ t, direction: step.fired });
  }
  return { state, fires };
};

const directions = (fires: { direction: TiltDirection }[]) => fires.map((fire) => fire.direction);

const one = (up: Vec3) => feed(createTilt(), 0, up, THRESHOLDS.normal).state;

const calibrated = (samples: readonly TiltKey[], now: number) =>
  calibrate(run(createTilt(), samples, landscapeUp).state, now);

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

it('exposes the tuned constants', () => {
  expect([NEUTRAL_WINDOW_MS, NEUTRAL_MIN, NEUTRAL_MAX, NEUTRAL_DEFAULT]).toEqual([1500, -35, 45, 10]);
  expect([POSE_MAX_TILT, POSE_MIN_SIDE, SIDE_MIN, SIDE_FREEZE, STALE_MS]).toEqual([35, 0.6, 0.5, 0.75, 1500]);
});

it('starts empty', () => {
  expect(createTilt()).toEqual({
    samples: [],
    neutral: NEUTRAL_DEFAULT,
    trigger: TRIGGER_START,
    side: null,
    tilt: null,
    upright: false,
    lastT: null,
  });
});

it('measures neutral on a forehead and fires on the nod (shape from a real Android run: 47.5 Hz, neutral 9.9, nod to -98 past neutral)', () => {
  const s = calibrated(ramp(keys([0, 9.9], [3000, 9.9]), 47.5), 3000);
  expect(s.neutral).toBeCloseTo(9.9, 1);
  const nod = ramp(keys([3021, 9.9], [3200, -88.1], [3400, -88.1], [3700, 9.9], [4200, 9.9]), 47.5);
  expect(directions(run(s, nod, landscapeUp).fires)).toEqual(['down']);
});

it('fires up on a tilt back that only reaches +53 past neutral (shape from a real iPhone run: 57.2 Hz, neutral 8.9)', () => {
  const s = calibrated(ramp(keys([0, 8.9], [3000, 8.9]), 57.2), 3000);
  expect(s.neutral).toBeCloseTo(8.9, 1);
  const back = ramp(keys([3021, 8.9], [3200, 61.9], [3400, 61.9], [3700, 8.9], [4200, 8.9]), 57.2);
  expect(directions(run(s, back, landscapeUp).fires)).toEqual(['up']);
});

it('uses only the last 1.5 s for neutral', () => {
  const s = calibrated(ramp(keys([0, 40], [3000, 40], [3000, 10], [4500, 10]), 60), 4500);
  expect(Math.abs(s.neutral - 10)).toBeLessThan(0.6);
});

it('leaves out samples that have aged past the window by the time of calibration', () => {
  const samples = keys([0, 40], [100, 20]);
  expect(calibrated(samples, 1500).neutral).toBeCloseTo(20, 6);
  expect(calibrated(samples, 1600).neutral).toBe(NEUTRAL_DEFAULT);
});

it('clamps neutral', () => {
  expect(calibrated(ramp(keys([0, 80], [2000, 80]), 60), 2000).neutral).toBe(45);
  expect(calibrated(ramp(keys([0, -60], [2000, -60]), 60), 2000).neutral).toBe(-35);
});

it('falls back to the default neutral with no samples', () => {
  expect(calibrate(createTilt(), 5000).neutral).toBe(NEUTRAL_DEFAULT);
});

it('cannot fire after a calibration until the phone has been near the new neutral', () => {
  const armed = run(createTilt(), keys([0, 10]), landscapeUp).state;
  expect(armed.trigger).toEqual({ name: 'armed' });
  expect(calibrate(armed, 0).trigger).toBe(TRIGGER_START);
});

it('never fires for a phone lying flat when the round starts', () => {
  const s = calibrated(ramp(keys([0, 88], [3000, 88]), 60), 3000);
  expect(s.neutral).toBe(45);
  expect(run(s, ramp(keys([3017, 88], [8000, 88]), 60), landscapeUp).fires).toEqual([]);
});

it('runs the trigger with the thresholds it is given', () => {
  const nod = ramp(keys([0, 10], [100, -20], [600, -20]), 60);
  expect(directions(run(createTilt(), nod, landscapeUp, THRESHOLDS.sensitif).fires)).toEqual(['down']);
  expect(run(createTilt(), nod, landscapeUp, THRESHOLDS.normal).fires).toEqual([]);
});

it('ignores unusable samples', () => {
  const s0 = run(createTilt(), keys([0, 10]), landscapeUp).state;
  for (const [t, up] of [
    [20, null],
    [NaN, landscapeUp(10)],
    [Infinity, landscapeUp(10)],
    [-5, landscapeUp(10)],
  ] as const) {
    const step = feed(s0, t, up, THRESHOLDS.normal);
    expect(step.state).toBe(s0);
    expect(step.fired).toBeNull();
  }
});

it('accepts a sample at the same time as the last one', () => {
  const s0 = one(landscapeUp(10));
  const s1 = feed(s0, 0, landscapeUp(10), THRESHOLDS.normal).state;
  expect(s1).not.toBe(s0);
  expect(s1.samples).toHaveLength(2);
});

it('keeps the sample buffer bounded', () => {
  const s = run(createTilt(), ramp(keys([0, 10], [10000, 10]), 60), landscapeUp).state;
  expect(s.samples.length).toBeLessThanOrEqual(92);
  expect(s.samples.every((sample) => sample.t > 10000 - NEUTRAL_WINDOW_MS)).toBe(true);
});

it('drops a sample exactly one window old', () => {
  const s = run(createTilt(), keys([0, 10], [1, 10], [1500, 10]), landscapeUp).state;
  expect(s.samples.map((sample) => sample.t)).toEqual([1, 1500]);
});

it('recognises the forehead pose', () => {
  expect(one(landscapeUp(10)).upright).toBe(true);
  expect(one(landscapeUp(10, -1)).upright).toBe(true);
  expect(one(portraitUp(10)).upright).toBe(false);
  expect(one(landscapeUp(50)).upright).toBe(false);
  expect(one(landscapeUp(-50)).upright).toBe(false);
  expect(one([0.55, 0.835, 0]).upright).toBe(false);
});

it('tracks which edge is up and freezes it during a nod', () => {
  let s = one(landscapeUp(10, 1));
  expect(s.side).toBe('right-up');
  s = feed(s, 20, landscapeUp(-80, 1), THRESHOLDS.normal).state;
  expect(s.side).toBe('right-up');
  s = feed(s, 40, [-0.17, 0, -0.985], THRESHOLDS.normal).state;
  expect(s.side).toBe('right-up');
  s = feed(s, 60, landscapeUp(10, -1), THRESHOLDS.normal).state;
  expect(s.side).toBe('left-up');
  expect(one(portraitUp(10)).side).toBeNull();
});

it('keeps the side while either the x axis is weak or the screen leans too far', () => {
  const right = one(landscapeUp(10));
  const next = (up: Vec3) => feed(right, 20, up, THRESHOLDS.normal).state.side;
  expect(next([-0.45, 0.893, 0])).toBe('right-up');
  expect(next([-0.6, 0, 0.8])).toBe('right-up');
  expect(next([-0.6, 0.53, 0.6])).toBe('left-up');
});

it('reports relative tilt, nearness and liveness', () => {
  const s = feed(createTilt(), 1000, landscapeUp(20), THRESHOLDS.normal).state;
  expect(relative(s)).toBeCloseTo(10, 6);
  expect(nearNeutral(s)).toBe(true);
  expect(nearNeutral(feed(s, 1020, landscapeUp(26), THRESHOLDS.normal).state)).toBe(false);
  expect(relative(createTilt())).toBeNull();
  expect(nearNeutral(createTilt())).toBe(false);
  expect(isLive(s, 2500)).toBe(true);
  expect(isLive(s, 2501)).toBe(false);
  expect(isLive(createTilt(), 0)).toBe(false);
});

it('does not modify the state it is given', () => {
  const s = deepFreeze(run(createTilt(), keys([0, 10], [20, 12]), landscapeUp).state);
  const before = structuredClone(s);
  expect(() => {
    feed(s, 40, landscapeUp(-60), THRESHOLDS.normal);
    calibrate(s, 40);
  }).not.toThrow();
  expect(s).toEqual(before);
});
