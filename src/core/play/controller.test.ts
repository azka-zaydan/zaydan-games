import { describe, expect, it } from 'vitest';
import { KILAS_MS, TAP_DEAF_MS, currentPlayer, type Cue, type Phase } from '../session/machine';
import { scoreboard } from '../session/results';
import { DEFAULT_SETTINGS } from '../settings';
import { card, keys } from '../test-support';
import { landscapeUp, ramp, type TiltKey } from '../tilt/test-support';
import { LOCK_MS, THRESHOLDS } from '../tilt/trigger';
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

const pile = [card('a'), card('b'), card('c')];
const opts = (over: Partial<PlayOptions> = {}): PlayOptions => ({
  pile,
  config: { secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: false, players: [] },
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

const LONG_UP = -TAP_DEAF_MS; // since when the ready screen has to be there to take a tap at 0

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

// Sensor readings shaped like a real phone's, each followed (or led) by a frame tick.
const forehead = (tilt: number): Vec3 | null => landscapeUp(tilt);

function drive(run: Run, path: readonly TiltKey[], { hz = 47.5, toUp = forehead, tickFirst = false } = {}): Run {
  const inputs = ramp(path, hz).flatMap(({ t, tilt }): PlayInput[] => {
    const reading: PlayInput = { type: 'reading', now: t, up: toUp(tilt) };
    const tick: PlayInput = { type: 'tick', now: t };
    return tickFirst ? [tick, reading] : [reading, tick];
  });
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

// When the card on screen was shown, given the 60 s it started with.
const shownAt = (run: Run) => endsAt(run) - 60000;

// Held still on the forehead from 0 to 4000: the countdown starts by itself and card `a` is dealt.
const firstCard = (over: Partial<PlayOptions> = {}): Run => drive(begin(over), keys([0, 9.9], [4000, 9.9]));

it('maps the tilt direction to an outcome', () => {
  expect([outcomeFor('down', 'nunduk-benar'), outcomeFor('up', 'nunduk-benar')]).toEqual(['benar', 'lewat']);
  expect([outcomeFor('down', 'dongak-benar'), outcomeFor('up', 'dongak-benar')]).toEqual(['lewat', 'benar']);
});

it('flashes for exactly as long as the trigger stays locked', () => {
  expect(KILAS_MS).toBe(LOCK_MS);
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

describe('a phone that is not on the forehead', () => {
  const phone = { hz: 60 };

  it.each([
    ['with tilt on', THRESHOLDS.normal],
    ['with tilt off', null],
  ])('never reveals the next card while it is lowered to tap, %s', (_, thresholds) => {
    let run = drive(begin({ thresholds }), keys([0, 10], [6000, 10], [6400, 30], [7000, 30]), phone);
    expect(current(run)).toBe('a');
    run = send(run, button('lewat', 7000));
    run = drive(run, keys([7000, 30], [9000, 30]), phone);
    expect(phase(run).name).toBe('jeda');
    run = drive(run, keys([9000, 30], [9600, 30], [10000, 10], [12000, 10]), phone);
    expect(current(run)).toBe('b');
    expect(shownAt(run)).toBeGreaterThanOrEqual(10200);
    expect(shownAt(run)).toBeLessThanOrEqual(11300);
    expect(outcomes(run)).toEqual(['lewat']);
  });

  it('never reveals the next card while it is lowered right after a tilt', () => {
    let run = drive(begin(), [...keys([0, 10]), ...swing(5000, 10, 60)], phone);
    expect(outcomes(run)).toEqual(['lewat']);
    // back at 10 degrees since 5679; lowered 500 ms later
    run = drive(run, keys([6179, 10], [6579, 40], [11579, 40]), phone);
    expect(phase(run).name).toBe('jeda');
    run = drive(run, keys([11579, 40], [11979, 10], [15000, 10]), phone);
    expect(current(run)).toBe('b');
    expect(Math.abs(shownAt(run) - (11979 + 1500))).toBeLessThan(300);
    expect(outcomes(run)).toEqual(['lewat']);
  });

  it.each([
    ['normal', THRESHOLDS.normal],
    ['sensitif', THRESHOLDS.sensitif],
  ])('records nothing while it is raised after a countdown started in the hand, %s', (_, thresholds) => {
    let run = drive(begin({ thresholds }), keys([0, 55], [500, 55]), phone);
    run = send(run, lanjut(500));
    run = drive(run, keys([500, 55], [4000, 55]), phone);
    expect(current(run)).toBe('a');
    run = drive(run, keys([4000, 55], [4600, 8], [6000, 8]), phone);
    expect(run.phases).toEqual(['siap', 'hitung', 'kartu']);
    expect(outcomes(run)).toEqual([]);
    run = drive(run, [...keys([6000, 8]), ...swing(7000, 8, -60)], phone);
    expect(outcomes(run)).toEqual(['benar']);
  });

  it('does not start the first countdown from a hand held steady past the first pose', () => {
    const run = drive(begin(), keys([0, 40], [10000, 40]), phone);
    expect(run.phases).toEqual(['siap']);
  });

  it('counts a nod from a forehead that leans further than the first pose allows', () => {
    let run = send(drive(begin(), keys([0, 38], [500, 38]), phone), lanjut(500));
    run = drive(run, [...keys([500, 38]), ...swing(4100, 38, -40)], phone);
    expect(outcomes(run)).toEqual(['benar']);
  });

  it('waits for a forehead at 36 degrees after it was lowered to tap', () => {
    let run = send(drive(begin(), keys([0, 36], [500, 36]), phone), lanjut(500));
    run = drive(run, keys([500, 36], [6000, 36], [6400, 62], [7000, 62]), phone);
    expect(outcomes(run)).toEqual([]);
    run = send(run, button('lewat', 7000));
    run = drive(run, keys([7000, 62], [12800, 62]), phone);
    expect(phase(run)).toMatchObject({ name: 'jeda', wait: 'pose' });
    run = drive(run, keys([12800, 62], [13200, 36], [15000, 36]), phone);
    expect(current(run)).toBe('b');
    expect(Math.abs(shownAt(run) - (13200 + 600))).toBeLessThan(300);
  });

  it('moves on by itself after a button on a tablet that stands on a table', () => {
    let run = drive(begin({ thresholds: null, now: LONG_UP }), keys([0, 88], [100, 88]), phone);
    run = send(run, lanjut(100));
    run = drive(run, keys([100, 88], [5000, 88]), phone);
    run = send(run, button('lewat', 5000));
    run = drive(run, keys([5000, 88], [8700, 88]), phone);
    expect(phase(run)).toMatchObject({ name: 'jeda', wait: 'time' });
    run = drive(run, keys([8700, 88], [8900, 88]), phone);
    expect(current(run)).toBe('b');
    expect(Math.abs(shownAt(run) - 8800)).toBeLessThan(40);
  });

  it.each([
    ['reading', false],
    ['tick', true],
  ])('takes a fresh pose after the page was hidden, when a %s comes first', (_, tickFirst) => {
    const order = { ...phone, tickFirst };
    let run = drive(begin(), keys([0, 10], [6000, 10]), order);
    const remaining = endsAt(run) - 6000;
    run = send(run, hidden(6000));
    run = drive(run, keys([16000, 10], [16550, 10]), order);
    expect(phase(run).name).toBe('siap');
    run = drive(run, keys([16550, 10], [16650, 10]), order);
    expect(phase(run).name).toBe('hitung');
    run = drive(run, keys([16650, 10], [19700, 10]), order);
    expect(current(run)).toBe('a');
    expect(Math.abs(endsAt(run) - remaining - 19600)).toBeLessThan(60);
  });

  it('keeps waiting after the page was hidden only briefly and the pose never changed', () => {
    let run = send(drive(begin(), keys([0, 10], [6000, 10]), phone), hidden(6000));
    run = drive(run, keys([7000, 10], [12000, 10]), phone);
    expect(phase(run)).toEqual({ name: 'siap', since: 6000 });
  });
});

it('named: three players hand the phone on to the recap, and nobody meets their own card', () => {
  const written = [
    card('b1', ['Budi']),
    card('t1', ['Tono']),
    card('s1', ['Sari']),
    card('t2', ['Tono']),
    card('t3', ['Tono']),
    card('s2', ['Sari']),
    card('n1'),
  ];
  const players = ['Budi', 'Sari', 'Tono'];
  const config = { secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: false, players } as const;
  let run = begin({ pile: written, config });
  let now = 0;
  let tilt = 10;
  const move = (...legs: [ms: number, to: number][]) => {
    const path = keys([now, tilt]);
    for (const [ms, to] of legs) {
      now += ms;
      tilt = to;
      path.push({ t: now, tilt });
    }
    run = drive(run, path, { hz: 60 });
  };
  const nod = () => move([180, -60], [200, -60], [300, 10], [600, 10]);
  const tiltBack = () => move([180, 60], [200, 60], [300, 10], [2500, 10]);
  const showing = (player: string, key: string) => {
    expect(phase(run).name).toBe('kartu');
    expect([currentPlayer(run.state.session), current(run)]).toEqual([player, key]);
  };
  // Lowered to read the answer, one tap, then the next player raises it.
  const handOver = (to: string) => {
    expect(phase(run).name).toBe('jawaban');
    move([400, 30], [1500, 30]);
    run = send(run, lanjut(now));
    move([1500, 30]);
    expect(phase(run).name).toBe('siap');
    expect(currentPlayer(run.state.session)).toBe(to);
    move([400, 10], [650, 10]);
    expect(phase(run).name).toBe('hitung');
    move([3000, 10]);
  };

  move([4000, 10]);
  showing('Budi', 't1');
  nod();
  handOver('Sari');
  showing('Sari', 'b1');
  tiltBack();
  showing('Sari', 't2');
  nod();
  handOver('Tono');
  showing('Tono', 's1');
  run = send(run, button('lewat', now));
  move([1600, 10]);
  showing('Tono', 's2');
  move([61000, 10]);
  handOver('Budi');
  showing('Budi', 't3');
  nod();
  handOver('Sari');
  showing('Sari', 'n1');
  nod();
  expect(phase(run).name).toBe('jawaban');
  run = send(run, lanjut(now));
  expect(phase(run).name).toBe('rekap');

  const { results } = run.state.session;
  expect(results.map(({ player, card, outcome }) => [player, card.key, outcome])).toEqual([
    ['Budi', 't1', 'benar'],
    ['Sari', 'b1', 'lewat'],
    ['Sari', 't2', 'benar'],
    ['Tono', 's1', 'lewat'],
    ['Tono', 's2', 'waktu-abis'],
    ['Budi', 't3', 'benar'],
    ['Sari', 'n1', 'benar'],
  ]);
  expect(results.filter(({ player, card }) => player !== null && card.authors.includes(player))).toEqual([]);
  expect(scoreboard(results, players)).toEqual([
    { player: 'Budi', tally: { benar: 2, lewat: 0, waktuAbis: 0 } },
    { player: 'Sari', tally: { benar: 2, lewat: 1, waktuAbis: 0 } },
    { player: 'Tono', tally: { benar: 0, lewat: 1, waktuAbis: 1 } },
  ]);
});

describe('whole sessions', () => {
  it('a whole session by tilt (47.5 Hz, neutral 9.9)', () => {
    let run = firstCard({ config: { secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: true, players: [] } });
    expect(current(run)).toBe('a');
    expect(Math.abs(run.state.tilt.neutral - 9.9)).toBeLessThan(0.5);

    // nod: correct, so the answer is shown, as asked for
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

  it('a nod goes on to the next card and neutral follows the forehead', () => {
    let run = drive(begin(), keys([0, 10], [4000, 10]));
    expect(Math.abs(run.state.tilt.neutral - 10)).toBeLessThan(0.5);
    run = drive(run, keys([4000, 10], [4180, -45], [4380, -45]));
    expect(outcomes(run)).toEqual(['benar']);
    run = drive(run, keys([4380, -45], [4680, 2], [8000, 2]));
    expect(run.phases).toEqual(['siap', 'hitung', 'kartu', 'kilas', 'jeda', 'kartu']);
    expect(current(run)).toBe('b');
    expect(outcomes(run)).toEqual(['benar']);
    expect(Math.abs(run.state.tilt.neutral - 2)).toBeLessThan(1);
  });

  // A nod that answers card `a`, after which the head comes to rest 20 degrees off its neutral: upright, but not
  // near it. `at` is a time by which the cover has been up, and the phone upright, for more than 3 s.
  const lingering = () => {
    const at = 9000;
    let run = drive(begin(), keys([0, 10], [4000, 10]));
    run = drive(run, keys([4000, 10], [4180, -45], [4380, -45], [4680, 30], [at, 30]));
    expect(outcomes(run)).toEqual(['benar']);
    return { run, at };
  };

  it('a holder who lingers in a tilt gets the next card on lanjut, and a new neutral', () => {
    const { run: waiting, at } = lingering();
    expect(phase(waiting)).toMatchObject({ name: 'jeda', wait: 'neutral', fresh: false });
    expect(waiting.state.tilt.neutral).toBeCloseTo(10, 0);
    let run = send(waiting, lanjut(at));
    expect(run.phases).toEqual(['siap', 'hitung', 'kartu', 'kilas', 'jeda', 'kartu']);
    expect(current(run)).toBe('b');
    expect(run.state.tilt.neutral).toBeCloseTo(30, 0);
    expect(run.state.tilt.base).toBe(run.state.tilt.neutral);

    // Far enough from the old neutral to be a lewat, but not from the new one.
    run = drive(run, keys([at, 30], [at + 200, 42], [at + 700, 42]));
    expect(phase(run).name).toBe('kartu');
    expect(outcomes(run)).toEqual(['benar']);
  });

  it('a phone taken away and seated at a new tilt gets the next card and a new neutral', () => {
    const { run: waiting, at } = lingering();
    let run = drive(waiting, keys([at, 80], [at + 1200, 80]));
    expect(phase(run)).toMatchObject({ name: 'jeda', fresh: true });
    const seatedAt = at + 1220;
    run = drive(run, keys([seatedAt, 30], [seatedAt + 2950, 30]));
    expect(phase(run).name).toBe('jeda');
    run = drive(run, keys([seatedAt + 2970, 30], [seatedAt + 3100, 30]));
    expect(current(run)).toBe('b');
    expect(Math.abs(shownAt(run) - (seatedAt + 3000))).toBeLessThan(50);
    expect(run.state.tilt.neutral).toBeCloseTo(30, 0);
    expect(run.state.tilt.base).toBe(run.state.tilt.neutral);
    expect(outcomes(run)).toEqual(['benar']);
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

  it('with the cover off, a tilt back that swings into a nod does not answer the next card', () => {
    let run = firstCard({ config: { secondsPerCard: 60, turnSeconds: null, jeda: false, jawaban: false, players: [] } });
    run = drive(run, keys([4000, 9.9], [4180, 50], [4400, 50]));
    expect(outcomes(run)).toEqual(['lewat']);
    const flash = phase(run);
    if (flash.name !== 'kilas') throw new Error(`no flash in ${flash.name}`);
    const fired = flash.endsAt - KILAS_MS;

    // still tilted back when the flash is over and the next card is up
    run = drive(run, keys([4400, 50], [fired + 900, 50]));
    expect([phase(run).name, current(run)]).toEqual(['kartu', 'b']);

    // the head comes back and swings on into a nod
    run = drive(run, keys([fired + 900, 50], [fired + 1100, -50], [fired + 1400, -50]));
    expect(outcomes(run)).toEqual(['lewat']);
    expect([phase(run).name, current(run)]).toEqual(['kartu', 'b']);
  });

  it('a nod during the countdown is not counted and does not disturb the first card', () => {
    let run = send(begin({ now: LONG_UP }), lanjut(0));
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
    let run = drive(begin({ now: LONG_UP }), keys([0, 88], [100, 88]), flat);
    run = send(run, lanjut(100));
    run = drive(run, keys([100, 88], [3120, 88]), flat);
    expect(phase(run).name).toBe('kartu');
    const later = drive({ ...run, phases: ['kartu'] }, keys([3120, 88], [20000, 88]), flat);
    expect(later.phases).toEqual(['kartu']);
    expect(outcomes(later)).toEqual([]);
    expect(later.cues).toEqual(['tick', 'tick', 'tick']);
  });

  it('no sensor at all', () => {
    let run = send(begin({ now: LONG_UP }), lanjut(0));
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

  it('`optionsFrom` maps settings, `jawaban` too', () => {
    const players = ['Budi', 'Sari'];
    const from = (over: Partial<typeof DEFAULT_SETTINGS>) =>
      optionsFrom({ ...DEFAULT_SETTINGS, ...over }, pile, players, 7);
    expect(from({})).toEqual({
      pile,
      config: { secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: false, players: [] },
      thresholds: THRESHOLDS.normal,
      tiltMeans: 'nunduk-benar',
      now: 7,
    });
    expect(from({ named: true }).config.players).toEqual(players);
    expect(from({ sensitivity: 'kalem' }).thresholds).toEqual(THRESHOLDS.kalem);
    expect(from({ sensitivity: 'mati' }).thresholds).toBeNull();
    expect(from({ tiltMeans: 'dongak-benar' }).tiltMeans).toBe('dongak-benar');
    expect(from({ secondsPerCard: 120, jeda: false, jawaban: true }).config).toEqual({
      secondsPerCard: 120,
      turnSeconds: null,
      jeda: false,
      jawaban: true,
      players: [],
    });
    expect(from({ secondsPerCard: null }).config.secondsPerCard).toBeNull();
    expect(createPlay(from({ turnSeconds: 90 })).session.config.turnSeconds).toBe(90);
  });

  it('`optionsFrom` hands over players only when named and there are enough of them', () => {
    const from = (named: boolean, players: readonly string[]) =>
      optionsFrom({ ...DEFAULT_SETTINGS, named }, pile, players, 7).config.players;
    expect(from(true, ['Budi'])).toEqual([]);
    expect(from(true, ['Budi', 'Sari'])).toEqual(['Budi', 'Sari']);
    expect(from(false, ['Budi', 'Sari'])).toEqual([]);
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
