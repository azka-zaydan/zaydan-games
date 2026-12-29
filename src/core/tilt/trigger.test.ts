import { expect, it } from 'vitest';
import { ramp, type TiltKey } from './synthetic';
import {
  HOLD_MS,
  LOCK_MS,
  REARM_DEG,
  THRESHOLDS,
  TRIGGER_START,
  stepTrigger,
  type Thresholds,
  type TiltDirection,
  type TriggerState,
} from './trigger';

const ARMED: TriggerState = { name: 'armed' };

const keys = (...pairs: [t: number, tilt: number][]): TiltKey[] => pairs.map(([t, tilt]) => ({ t, tilt }));

const fold = (samples: readonly TiltKey[], thresholds: Thresholds, start: TriggerState) => {
  let state = start;
  const fires: { t: number; direction: TiltDirection }[] = [];
  for (const { t, tilt } of samples) {
    const step = stepTrigger(state, t, tilt, thresholds);
    state = step.state;
    if (step.fired) fires.push({ t, direction: step.fired });
  }
  return fires;
};

const run = (stream: TiltKey[], thresholds = THRESHOLDS.normal, start: TriggerState = ARMED) =>
  fold(ramp(stream, 60), thresholds, start);

const directions = (fires: { direction: TiltDirection }[]) => fires.map((fire) => fire.direction);

it('exposes the tuned constants', () => {
  expect(THRESHOLDS).toEqual({
    sensitif: { down: -25, up: 22 },
    normal: { down: -35, up: 30 },
    kalem: { down: -45, up: 38 },
  });
  expect([HOLD_MS, LOCK_MS, REARM_DEG]).toEqual([80, 800, 15]);
  expect(TRIGGER_START).toEqual({ name: 'waiting' });
});

it('a fast deep nod fires down once', () => {
  const stream = keys([0, 0], [150, -98], [350, -98], [550, 0]);
  const fires = run(stream);
  expect(directions(fires)).toEqual(['down']);
  const firstBeyond = ramp(stream, 60).find((sample) => sample.tilt < -35);
  expect(firstBeyond).toBeDefined();
  expect(fires[0].t - (firstBeyond?.t ?? Infinity)).toBeGreaterThanOrEqual(80);
});
it('a shallow tilt back fires up', () => {
  expect(directions(run(keys([0, 0], [200, 50], [400, 50], [600, 0])))).toEqual(['up']);
});
it('a 30 degree nod does not fire', () => {
  expect(run(keys([0, 0], [150, -30], [450, -30], [600, 0]))).toEqual([]);
});
it('exactly on the threshold does not fire', () => {
  expect(run(keys([0, -35], [500, -35]))).toEqual([]);
  expect(run(keys([0, 30], [500, 30]))).toEqual([]);
});
it('a held tilt fires once', () => {
  expect(directions(run(keys([0, 0], [100, -60], [3100, -60])))).toEqual(['down']);
});
it('it fires again after returning to neutral', () => {
  const stream = keys([0, 0], [100, -60], [400, -60], [500, 0], [1500, 0], [1600, -60], [1900, -60]);
  expect(directions(run(stream))).toEqual(['down', 'down']);
});
it('a blip shorter than the hold does not fire', () => {
  expect(run(keys([0, 0], [1, -60], [50, -60], [51, 0], [400, 0]))).toEqual([]);
});
it('stays locked for 800 ms even when back at neutral', () => {
  const stream = keys([0, 0], [50, -60], [200, -60], [250, 0], [400, 0], [450, -60], [700, -60]);
  expect(directions(run(stream))).toEqual(['down']);
});
it('does not re-arm while still tilted', () => {
  expect(directions(run(keys([0, 0], [100, 60], [2000, 60], [2100, 40], [4000, 40])))).toEqual(['up']);
});
it('switching direction restarts the hold', () => {
  const samples = keys([0, -40], [40, 40], [100, 40], [130, 40]);
  expect(fold(samples, THRESHOLDS.normal, ARMED)).toEqual([{ t: 130, direction: 'up' }]);
});
it('waiting never fires until near neutral', () => {
  const stream = keys([0, 45], [2000, 45], [2200, 0], [2400, 0], [2600, 45], [3000, 45]);
  const fires = run(stream, THRESHOLDS.normal, TRIGGER_START);
  expect(directions(fires)).toEqual(['up']);
  expect(fires[0].t).toBeGreaterThan(2600);
});
it('sensitif fires at -30, normal does not', () => {
  const stream = keys([0, 0], [100, -30], [600, -30]);
  expect(directions(run(stream, THRESHOLDS.sensitif))).toEqual(['down']);
  expect(run(stream, THRESHOLDS.normal)).toEqual([]);
});
it('kalem needs more than -45', () => {
  expect(run(keys([0, 0], [100, -44], [600, -44]), THRESHOLDS.kalem)).toEqual([]);
  expect(directions(run(keys([0, 0], [100, -46], [600, -46]), THRESHOLDS.kalem))).toEqual(['down']);
});

it('includes the boundary of the re-arm band, the hold and the lock', () => {
  const step = (state: TriggerState, t: number, rel: number) => stepTrigger(state, t, rel, THRESHOLDS.normal);
  expect(step(TRIGGER_START, 0, -15).state).toEqual(ARMED);
  const fired = step({ name: 'holding', direction: 'down', since: 100 }, 180, -40);
  expect(fired).toEqual({ state: { name: 'locked', until: 980 }, fired: 'down' });
  expect(step(fired.state, 980, 15).state).toEqual(ARMED);
});
it('drops back to armed when the hold is abandoned', () => {
  const holding: TriggerState = { name: 'holding', direction: 'up', since: 0 };
  expect(stepTrigger(holding, 200, 20, THRESHOLDS.normal)).toEqual({ state: ARMED, fired: null });
});
it('returns the same state object when nothing changes', () => {
  const cases: [TriggerState, number][] = [
    [TRIGGER_START, 40],
    [ARMED, 0],
    [{ name: 'holding', direction: 'down', since: 0 }, -40],
    [{ name: 'locked', until: 800 }, 0],
    [{ name: 'locked', until: 10 }, 40],
  ];
  for (const [state, rel] of cases) {
    const step = stepTrigger(state, 20, rel, THRESHOLDS.normal);
    expect(step.state).toBe(state);
    expect(step.fired).toBeNull();
  }
});

it('ramps linearly and ends exactly on the last key', () => {
  expect(ramp(keys([0, 0], [250, 10]), 10)).toEqual(keys([0, 0], [100, 4], [200, 8], [250, 10]));
});
it('ramps a single key to just that sample', () => {
  expect(ramp(keys([5, 12]), 60)).toEqual(keys([5, 12]));
});
it('ramps across keys that share a time', () => {
  expect(ramp(keys([0, 0], [100, 0], [100, 50], [200, 50]), 10)).toEqual(keys([0, 0], [100, 50], [200, 50]));
  expect(ramp(keys([0, 1], [0, 2]), 10)).toEqual(keys([0, 2]));
});
