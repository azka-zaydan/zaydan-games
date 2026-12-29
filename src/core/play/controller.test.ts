import { describe, expect, it } from 'vitest';
import type { PileCard } from '../deck/types';
import type { Cue, Phase } from '../session/machine';
import { DEFAULT_SETTINGS } from '../settings';
import { landscapeUp, ramp, type TiltKey } from '../tilt/synthetic';
import { THRESHOLDS } from '../tilt/trigger';
import { gravityToUp, type Vec3 } from '../tilt/vector';
import {
  advance,
  createPlay,
  optionsFrom,
  outcomeFor,
  type PlayInput,
  type PlayOptions,
  type PlayState,
} from './controller';

const card = (key: string): PileCard => ({ key, text: key, style: 'jelasin', authors: [] });
const pile = [card('a'), card('b'), card('c')];
const opts = (over: Partial<PlayOptions> = {}): PlayOptions => ({
  pile,
  config: { secondsPerCard: 60, jeda: true, nonstop: false, players: [] },
  thresholds: THRESHOLDS.normal,
  tiltMeans: 'nunduk-benar',
  now: 0,
  ...over,
});

// A play under way, with everything it has produced so far.
interface Run {
  state: PlayState;
  cues: Cue[];
  phases: Phase['name'][]; // distinct consecutive phase names, in order
}

const begin = (over: Partial<PlayOptions> = {}): Run => {
  const state = createPlay(opts(over));
  return { state, cues: [], phases: [state.session.phase.name] };
};

function send(run: Run, ...inputs: PlayInput[]): Run {
  let { state } = run;
  const cues = [...run.cues];
  const phases = [...run.phases];
  for (const input of inputs) {
    const next = advance(state, input);
    state = next.state;
    cues.push(...next.cues);
    if (state.session.phase.name !== phases.at(-1)) phases.push(state.session.phase.name);
  }
  return { state, cues, phases };
}

const keys = (...pairs: [t: number, tilt: number][]): TiltKey[] => pairs.map(([t, tilt]) => ({ t, tilt }));

// Sensor readings shaped like a real phone's, each followed by a frame tick.
const forehead = (tilt: number): Vec3 | null => landscapeUp(tilt);

function drive(run: Run, path: readonly TiltKey[], { hz = 47.5, toUp = forehead } = {}): Run {
  const inputs = ramp(path, hz).flatMap(({ t, tilt }): PlayInput[] => [
    { type: 'reading', now: t, up: toUp(tilt) },
    { type: 'tick', now: t },
  ]);
  return send(run, ...inputs);
}

function idle(run: Run, from: number, to: number, stepMs = 50): Run {
  const inputs: PlayInput[] = [];
  for (let now = from; now <= to; now += stepMs) inputs.push({ type: 'tick', now });
  return send(run, ...inputs);
}

const lanjut = (now: number): PlayInput => ({ type: 'lanjut', now });
const hidden = (now: number): PlayInput => ({ type: 'hidden', now });
const button = (type: 'benar' | 'lewat', now: number): PlayInput => ({ type, now, source: 'button' });

// From neutral at `start` to `peak` and back, then held at neutral for `rest` ms.
const swing = (start: number, neutral: number, peak: number, rest = 500) =>
  keys(
    [start, neutral],
    [start + 179, peak],
    [start + 379, peak],
    [start + 679, neutral],
    [start + 679 + rest, neutral],
  );

const phase = (run: Run) => run.state.session.phase;
const current = (run: Run) => run.state.session.current?.key;
const outcomes = (run: Run) => run.state.session.results.map((result) => result.outcome);
const endsAt = (run: Run): number => {
  const shown = phase(run);
  if (shown.name !== 'kartu' || shown.endsAt === null) throw new Error(`no card timer in ${shown.name}`);
  return shown.endsAt;
};

// Held still on the forehead from 0 to 4000: the countdown starts by itself and card `a` is dealt.
const firstCard = (over: Partial<PlayOptions> = {}): Run => drive(begin(over), keys([0, 9.9], [4000, 9.9]));

it('maps the tilt direction to an outcome', () => {
  expect([outcomeFor('down', 'nunduk-benar'), outcomeFor('up', 'nunduk-benar')]).toEqual(['benar', 'lewat']);
  expect([outcomeFor('down', 'dongak-benar'), outcomeFor('up', 'dongak-benar')]).toEqual(['lewat', 'benar']);
});

// Held still with the screen facing the friends, then no frame tick until the test sends one.
const read = (now: number): PlayInput => ({ type: 'reading', now, up: landscapeUp(10) });

it('updates the sense before the tick, so a stale pose starts nothing', () => {
  const run = send(begin(), read(0), { type: 'tick', now: 1600 });
  expect(phase(run).name).toBe('siap');
});

it('tells the session about the sensor only when something changed', () => {
  const run = send(begin(), read(0), read(700));
  expect(phase(run).name).toBe('siap');
});

it('resolves cards with the thresholds it was given', () => {
  const nod = (thresholds: PlayOptions['thresholds']) =>
    drive(firstCard({ thresholds }), swing(4100, 9.9, 9.9 - 40));
  const calm = nod(THRESHOLDS.kalem);
  expect(phase(calm).name).toBe('kartu');
  expect(outcomes(calm)).toEqual([]);
  expect(outcomes(nod(THRESHOLDS.normal))).toEqual(['benar']);
});

it('measures the nod from the neutral calibrated at the end of the countdown', () => {
  let run = drive(begin(), keys([0, 25], [4000, 25]));
  expect(Math.abs(run.state.tilt.neutral - 25)).toBeLessThan(0.5);
  run = drive(run, swing(4100, 25, 25 - 40));
  expect(outcomes(run)).toEqual(['benar']);
});

describe('whole sessions', () => {
  it('a whole session by tilt (47.5 Hz, neutral 9.9)', () => {
    let run = firstCard();
    expect(current(run)).toBe('a');
    expect(Math.abs(run.state.tilt.neutral - 9.9)).toBeLessThan(0.5);

    // nod: correct, so the answer is shown
    run = drive(run, swing(4100, 9.9, -88.1));
    expect(phase(run).name).toBe('jawaban');
    run = send(run, lanjut(5400));

    run = drive(run, keys([5400, 9.9], [9400, 9.9]));
    expect(current(run)).toBe('b');

    // tilt back: pass, and the next card follows without `siap`
    run = drive(run, swing(9400, 9.9, 63.9, 3000));
    expect(phase(run).name).toBe('kartu');
    expect(current(run)).toBe('c');

    run = drive(run, keys([13100, 9.9], [74100, 9.9]));
    expect(phase(run).name).toBe('jawaban');
    run = send(run, lanjut(74200));

    expect(run.phases).toEqual([
      ...['siap', 'hitung', 'kartu', 'kilas', 'jawaban'],
      ...['siap', 'hitung', 'kartu', 'kilas', 'jeda', 'kartu', 'kilas', 'jawaban', 'rekap'],
    ]);
    expect(outcomes(run)).toEqual(['benar', 'lewat', 'waktu-abis']);
    for (const cue of ['benar', 'lewat', 'waktu-abis']) expect(run.cues.filter((c) => c === cue)).toHaveLength(1);
    const timeout = run.cues.indexOf('waktu-abis');
    expect(run.cues.slice(timeout - 10, timeout)).toEqual(Array(10).fill('tick'));
  });

  it('the same through gravity readings with the inverted sign (57.2 Hz, neutral 8.9)', () => {
    const inverted = (tilt: number) => {
      const [x, y, z] = landscapeUp(tilt);
      return gravityToUp(-9.81 * x, -9.81 * y, -9.81 * z, -1);
    };
    const phone = { hz: 57.2, toUp: inverted };
    let run = drive(begin(), keys([0, 8.9], [4000, 8.9]), phone);
    expect(current(run)).toBe('a');
    expect(Math.abs(run.state.tilt.neutral - 8.9)).toBeLessThan(0.5);
    run = drive(run, swing(4100, 8.9, 61.9), phone);
    expect(outcomes(run)).toEqual(['lewat']);
  });

  it('`dongak-benar` swaps the meaning', () => {
    const run = drive(firstCard({ tiltMeans: 'dongak-benar' }), swing(4100, 9.9, 63.9));
    expect(outcomes(run)).toEqual(['benar']);
  });

  it('with tilt off a nod does nothing, the pose still works', () => {
    let run = firstCard({ thresholds: null });
    expect(run.phases).toEqual(['siap', 'hitung', 'kartu']);
    run = drive(run, swing(4100, 9.9, -88.1));
    expect(phase(run).name).toBe('kartu');
    expect(outcomes(run)).toEqual([]);
    run = send(run, button('benar', 5400));
    expect(phase(run).name).toBe('kilas');
    expect(outcomes(run)).toEqual(['benar']);
  });

  it('a 30 degree nod does not resolve the card', () => {
    const run = drive(firstCard(), swing(4100, 9.9, 9.9 - 30));
    expect(phase(run).name).toBe('kartu');
    expect(outcomes(run)).toEqual([]);
  });

  it('a nod during the countdown is not counted and does not disturb the first card', () => {
    let run = send(begin(), lanjut(0));
    run = drive(run, keys([0, 9.9], [400, 9.9], [600, -88.1], [900, -88.1], [1200, 9.9]));
    expect(phase(run).name).toBe('hitung');
    run = drive(run, keys([1200, 9.9], [3100, 9.9]));
    expect(phase(run).name).toBe('kartu');
    expect(Math.abs(endsAt(run) - 63000)).toBeLessThan(25);
    expect(outcomes(run)).toEqual([]);
    expect(Math.abs(run.state.tilt.neutral - 9.9)).toBeLessThan(0.5);
    run = drive(run, swing(3200, 9.9, -88.1));
    expect(outcomes(run)).toEqual(['benar']);
  });

  it('a phone lying flat never passes a card by itself', () => {
    const flat = { hz: 60 };
    let run = drive(begin(), keys([0, 88], [100, 88]), flat);
    run = send(run, lanjut(100));
    run = drive(run, keys([100, 88], [3120, 88]), flat);
    expect(phase(run).name).toBe('kartu');
    const later = drive({ ...run, phases: ['kartu'] }, keys([3120, 88], [20000, 88]), flat);
    expect(later.phases).toEqual(['kartu']);
    expect(outcomes(later)).toEqual([]);
    expect(later.cues).toEqual(['tick', 'tick', 'tick']);
  });

  it('no sensor at all', () => {
    let run = send(begin(), lanjut(0));
    run = idle(run, 0, 4950);
    run = send(run, button('lewat', 5000));
    run = idle(run, 5000, 8750);
    expect(phase(run)).toMatchObject({ name: 'jeda', wait: 'time' });
    run = idle(run, 8800, 8800);
    expect(phase(run).name).toBe('kartu');
    expect(current(run)).toBe('b');
  });

  it('the sensor stopping mid-session does not stall jeda', () => {
    let run = firstCard();
    expect(current(run)).toBe('a');
    // tilt back and stay there; the last reading is at 5200
    run = drive(run, keys([4000, 9.9], [4200, 49.9], [5200, 49.9]));
    expect(outcomes(run)).toEqual(['lewat']);
    expect(phase(run)).toMatchObject({ name: 'jeda', wait: 'neutral', endsAt: null });
    run = idle(run, 5250, 6800);
    expect(phase(run)).toMatchObject({ name: 'jeda', wait: 'time' });
    run = idle(run, 6850, 5200 + 1500 + 3000 + 100);
    expect(phase(run).name).toBe('kartu');
    expect(current(run)).toBe('b');
  });

  it('hiding mid-card keeps the card and its remaining time', () => {
    let run = firstCard();
    const first = endsAt(run);
    run = send(run, hidden(20000), lanjut(30000));
    run = drive(run, keys([30000, 9.9], [33100, 9.9]));
    expect(phase(run).name).toBe('kartu');
    expect(current(run)).toBe('a');
    expect(Math.abs(endsAt(run) - (33000 + (first - 20000)))).toBeLessThan(150);
  });

  it('`optionsFrom` maps settings', () => {
    const players = ['Budi', 'Sari'];
    const from = (over: Partial<typeof DEFAULT_SETTINGS>) =>
      optionsFrom({ ...DEFAULT_SETTINGS, ...over }, pile, players, 7);
    expect(from({})).toEqual({
      pile,
      config: { secondsPerCard: 60, jeda: true, nonstop: false, players: [] },
      thresholds: THRESHOLDS.normal,
      tiltMeans: 'nunduk-benar',
      now: 7,
    });
    expect(from({ named: true }).config.players).toEqual(players);
    expect(from({ sensitivity: 'kalem' }).thresholds).toEqual(THRESHOLDS.kalem);
    expect(from({ sensitivity: 'mati' }).thresholds).toBeNull();
    expect(from({ tiltMeans: 'dongak-benar' }).tiltMeans).toBe('dongak-benar');
    expect(from({ secondsPerCard: 120, jeda: false, nonstop: true }).config).toEqual({
      secondsPerCard: 120,
      jeda: false,
      nonstop: true,
      players: [],
    });
    expect(from({ secondsPerCard: null }).config.secondsPerCard).toBeNull();
  });

  it('nothing changes, same object', () => {
    // the sensor has gone quiet since it was last reported, which a finished session ignores
    const rekap = send(firstCard(), { type: 'udahan', now: 4100 }).state;
    expect(rekap.session.phase.name).toBe('rekap');
    expect(advance(rekap, { type: 'tick', now: 9000 }).state).toBe(rekap);

    const silent = createPlay(opts());
    expect(advance(silent, { type: 'reading', now: 100, up: null }).state).toBe(silent);
  });
});
