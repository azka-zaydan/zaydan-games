import { expect, it } from 'vitest';
import {
  CALIBRATE_MIN_SPAN_MS,
  NEUTRAL_DEFAULT,
  NEUTRAL_MAX,
  NEUTRAL_MIN,
  NEUTRAL_WINDOW_MS,
  POSE_MAX_TILT,
  POSE_MIN_SIDE,
  SETTLE_MIN_SPAN_MS,
  SETTLE_WINDOW_MS,
  SIDE_FREEZE,
  SIDE_MIN,
  STALE_MS,
  STEADY_SPREAD_DEG,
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
  let settledAt: number | null = null;
  const fires: { t: number; direction: TiltDirection }[] = [];
  for (const { t, tilt } of samples) {
    const step = feed(state, t, toUp(tilt), thresholds);
    state = step.state;
    if (state.settled) settledAt ??= t;
    if (step.fired) fires.push({ t, direction: step.fired });
  }
  return { state, fires, settledAt };
};

const directions = (fires: { direction: TiltDirection }[]) => fires.map((fire) => fire.direction);

const one = (up: Vec3) => feed(createTilt(), 0, up, THRESHOLDS.normal).state;

const calibrated = (samples: readonly TiltKey[], now: number) =>
  calibrate(run(createTilt(), samples, landscapeUp).state, now);

// Held on the forehead at 10 degrees from 0 to 3000, neutral measured, trigger armed.
const onForehead = () => run(calibrated(ramp(keys([0, 10], [3000, 10]), 60), 3000), keys([3000, 10]), landscapeUp).state;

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
  expect([SETTLE_WINDOW_MS, SETTLE_MIN_SPAN_MS, CALIBRATE_MIN_SPAN_MS, STEADY_SPREAD_DEG]).toEqual([600, 500, 1200, 10]);
});

it('starts empty', () => {
  expect(createTilt()).toEqual({
    samples: [],
    neutral: NEUTRAL_DEFAULT,
    settled: false,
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
  const samples = ramp(keys([0, 25], [100, 25], [100, 12], [1400, 12]), 60);
  expect(calibrated(samples, 1500)).toMatchObject({ settled: false });
  const s = calibrated(samples, 1600);
  expect(s.settled).toBe(true);
  expect(s.neutral).toBeCloseTo(12, 6);
});

it('leaves neutral alone when the phone is steady but not upright', () => {
  for (const tilt of [80, -60]) {
    const s = calibrated(ramp(keys([0, tilt], [2000, tilt]), 60), 2000);
    expect(s).toMatchObject({ settled: false, neutral: NEUTRAL_DEFAULT });
  }
  const measured = calibrated(ramp(keys([0, 20], [2000, 20]), 60), 2000);
  const lowered = run(measured, ramp(keys([2017, 60], [4000, 60]), 60), landscapeUp).state;
  const again = calibrate(lowered, 4000);
  expect(again.settled).toBe(false);
  expect(again.neutral).toBeCloseTo(20, 6);
});

it('leaves neutral alone with no samples', () => {
  expect(calibrate(createTilt(), 5000)).toEqual(createTilt());
});

it('takes a window as steady up to a 10 degree spread, and only when it is long enough', () => {
  const settles = (...pairs: [number, number][]) => calibrated(keys(...pairs), 1500).settled;
  expect(settles([200, 0], [1400, STEADY_SPREAD_DEG - 0.001])).toBe(true);
  expect(settles([200, 0], [1400, STEADY_SPREAD_DEG + 0.001])).toBe(false);
  expect(settles([201, 0], [1400, 0])).toBe(false);
  expect(settles([950, 0], [1450, 0])).toBe(true);
  expect(settles([951, 0], [1450, 0])).toBe(false);
  expect(settles([1500, 0])).toBe(false);
});

it('needs every sample of the window upright', () => {
  const samples = ramp(keys([0, 30], [3000, 30]), 60);
  const blipped = samples.map((sample, i) => (i === samples.length - 10 ? { ...sample, tilt: 36 } : sample));
  expect(calibrated(samples, 3000).settled).toBe(true);
  expect(calibrated(blipped, 3000).settled).toBe(false);
});

it('waits for a phone calibrated in the hand to settle on the forehead, and fires nothing until then', () => {
  const inHand = calibrated(ramp(keys([0, 55], [3500, 55]), 60), 3500);
  expect(inHand.settled).toBe(false);
  const raised = run(inHand, ramp(keys([3517, 55], [4000, 55], [4600, 8], [6000, 8]), 60), landscapeUp);
  expect(raised.fires).toEqual([]);
  expect(raised.settledAt).toBeGreaterThan(4600);
  expect(raised.settledAt).toBeLessThanOrEqual(5300);
  expect(Math.abs(raised.state.neutral - 8)).toBeLessThan(1.5);
  const nod = ramp(keys([6017, 8], [6200, -60], [6400, -60], [6700, 8]), 60);
  expect(directions(run(raised.state, nod, landscapeUp).fires)).toEqual(['down']);
});

it('measures the forehead, not the hand, when the phone was raised just before calibration', () => {
  const s = calibrated(ramp(keys([0, 45], [2000, 45], [2500, 10], [3000, 10]), 60), 3000);
  const held = run(s, ramp(keys([3017, 10], [3200, 10]), 60), landscapeUp);
  expect(held.state.settled).toBe(true);
  expect(Math.abs(held.state.neutral - 10)).toBeLessThan(1.5);
  const path = keys([3217, 10], [3400, -60], [3600, -60], [3900, 10], [5000, 10], [5200, 60], [5400, 60], [5700, 10]);
  expect(directions(run(held.state, ramp(path, 60), landscapeUp).fires)).toEqual(['down', 'up']);
});

it('settles at once on a forehead that wobbles a little', () => {
  const wobbly = ramp(keys([0, 0], [3000, 0]), 60).map(({ t }) => ({ t, tilt: 9.9 + 2 * Math.sin(t / 150) }));
  const s = calibrated(wobbly, 3000);
  expect(s.settled).toBe(true);
  expect(Math.abs(s.neutral - 9.9)).toBeLessThan(1);
});

it('cannot fire after a calibration until the phone has been near the new neutral', () => {
  const armed = onForehead();
  expect(armed.trigger).toEqual({ name: 'armed' });
  expect(calibrate(armed, 3000).trigger).toBe(TRIGGER_START);
});

it('never settles or fires for a phone lying flat', () => {
  let s = createTilt();
  for (const { t, tilt } of ramp(keys([0, 88], [20000, 88]), 60)) {
    const step = feed(s, t, landscapeUp(tilt), THRESHOLDS.normal);
    s = t === 3000 ? calibrate(step.state, t) : step.state;
    expect([s.settled, nearNeutral(s), step.fired]).toEqual([false, false, null]);
  }
});

it('runs the trigger with the thresholds it is given', () => {
  const nod = ramp(keys([3017, 10], [3100, -20], [3600, -20]), 60);
  expect(directions(run(onForehead(), nod, landscapeUp, THRESHOLDS.sensitif).fires)).toEqual(['down']);
  expect(run(onForehead(), nod, landscapeUp, THRESHOLDS.normal).fires).toEqual([]);
});

it('starts the trigger over after a gap in the samples', () => {
  const start = calibrated(ramp(keys([-3000, 10], [900, 10]), 60), 900);
  const held = run(start, keys([999, 10], [1000, -60], [1025, -60], [1050, -60]), landscapeUp);
  expect(held.state.trigger.name).toBe('holding');
  expect(run(held.state, keys([1050 + STALE_MS, -60]), landscapeUp).fires).toHaveLength(1);
  const resumed = run(held.state, ramp(keys([11050, -60], [12000, -60]), 60), landscapeUp);
  expect(resumed.fires).toEqual([]);
  const nod = ramp(keys([12017, -60], [12300, 10], [12600, 10], [12800, -60], [13100, -60]), 60);
  expect(directions(run(resumed.state, nod, landscapeUp).fires)).toEqual(['down']);
});

it('ignores unusable samples', () => {
  const s0 = run(createTilt(), keys([0, 10]), landscapeUp).state;
  for (const [t, up] of [
    [20, null],
    [NaN, landscapeUp(10)],
    [Infinity, landscapeUp(10)],
    [-5, landscapeUp(10)],
    [20, [NaN, NaN, NaN]],
    [20, [0, Infinity, 0]],
  ] as const) {
    const step = feed(s0, t, up, THRESHOLDS.normal);
    expect(step.state).toBe(s0);
    expect(step.fired).toBeNull();
  }
});

it('still measures a finite neutral after an unusable vector', () => {
  const forehead = run(createTilt(), ramp(keys([0, 10], [3000, 10]), 60), landscapeUp).state;
  const s = calibrate(feed(forehead, 3000, [NaN, NaN, NaN], THRESHOLDS.normal).state, 3000);
  expect(s.settled).toBe(true);
  expect(s.neutral).toBeCloseTo(10, 6);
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

it('leaves the boundary itself out of the pose', () => {
  // Vectors whose computed tilt is exactly the limit, with no rounding either way.
  const z = [35, -35].map((tilt) => landscapeUp(tilt)[2]);
  for (const up of z.map((value): Vec3 => [0.8, 0, value])) {
    const s = one(up);
    expect(Math.abs(s.tilt ?? 0)).toBe(POSE_MAX_TILT);
    expect(s.upright).toBe(false);
  }
  expect(one(landscapeUp(34.99)).upright).toBe(true);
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
  expect(next([-0.66, 0, SIDE_FREEZE])).toBe('right-up');
  expect(next([-0.66, 0, -SIDE_FREEZE])).toBe('right-up');
  expect(next([-0.66, 0, SIDE_FREEZE - 0.001])).toBe('left-up');
});

it('reports relative tilt and liveness', () => {
  const s = feed(createTilt(), 1000, landscapeUp(20), THRESHOLDS.normal).state;
  expect(relative(s)).toBeCloseTo(10, 6);
  expect(relative(createTilt())).toBeNull();
  expect(isLive(s, 2500)).toBe(true);
  expect(isLive(s, 2501)).toBe(false);
  expect(isLive(createTilt(), 0)).toBe(false);
});

it('is near neutral only within the re-arm band of a neutral that has been measured', () => {
  const at = (tilt: number) => nearNeutral(run(onForehead(), keys([3020, tilt]), landscapeUp).state);
  expect([at(24.9), at(25.1), at(-4.9), at(-5.1)]).toEqual([true, false, true, false]);
  expect(nearNeutral(createTilt())).toBe(false);
  expect(nearNeutral(one(landscapeUp(NEUTRAL_DEFAULT)))).toBe(false);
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
