import { expect, it } from 'vitest';
import type { PileCard } from '../deck/types';
import { coverStuck } from '../play/view';
import { card, deepFreeze } from '../test-support';
import {
  TAP_DEAF_MS,
  createSession,
  currentPlayer,
  hasNext,
  step,
  turnBudgetMs,
  unguessed,
  type Effect,
  type InputSource,
  type Phase,
  type Sense,
  type SessionConfig,
  type SessionEvent,
  type SessionState,
} from './machine';

const a = card('a');
const b = card('b');
const base: SessionConfig = { secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: false, players: [] };
const noTimer: SessionConfig = { ...base, secondsPerCard: null };
const showAnswer: SessionConfig = { ...base, jawaban: true };
const named: SessionConfig = { ...base, players: ['Budi', 'Sari'] };
const turnOf60: SessionConfig = { ...base, turnSeconds: 60, jeda: false };

const ON: Sense = { sensor: true, upright: true, nearNeutral: true, nearBase: true };
const OFF: Sense = { sensor: false, upright: false, nearNeutral: false, nearBase: false };
const TILTED: Sense = { ...ON, nearNeutral: false, nearBase: false };
const NEAR_BASE: Sense = { ...TILTED, nearBase: true };
const LOWERED: Sense = { ...TILTED, upright: false };

const tick = (now: number): SessionEvent => ({ type: 'tick', now });
const sense = (value: Sense, now: number): SessionEvent => ({ type: 'sense', now, sense: value });
const benar = (source: InputSource, now: number): SessionEvent => ({ type: 'benar', now, source });
const lewat = (source: InputSource, now: number): SessionEvent => ({ type: 'lewat', now, source });
const lanjut = (now: number): SessionEvent => ({ type: 'lanjut', now });
const udahan = (now: number): SessionEvent => ({ type: 'udahan', now });
const hidden = (now: number): SessionEvent => ({ type: 'hidden', now });

function run(state: SessionState, events: SessionEvent[]) {
  const effects: Effect[] = [];
  for (const event of events) {
    const result = step(state, event);
    state = result.state;
    effects.push(...result.effects);
  }
  return { state, effects };
}
const after = (state: SessionState, ...events: SessionEvent[]): SessionState => run(state, events).state;
const cues = (effects: Effect[]) => effects.flatMap((e) => (e.type === 'cue' ? [e.cue] : []));
const calibrations = (effects: Effect[]) => effects.filter((e) => e.type === 'calibrate').length;
const keys = (cards: readonly PileCard[]) => cards.map((c) => c.key);

type WaitingCover = Extract<Phase, { wait: 'neutral' | 'pose' }>;
// A cover that waits for the phone, from 5800 on and with nothing seen yet unless told otherwise.
const cover = (wait: WaitingCover['wait'], seen: Partial<WaitingCover>): WaitingCover => ({
  ...{ name: 'jeda', wait, since: 5800, uprightSince: null, lostSince: null, fresh: false, endsAt: null },
  ...seen,
});

// Its ready screen has been up long enough to take a tap at 0.
const ready = (pile: PileCard[], config = base): SessionState => createSession(pile, config, -TAP_DEAF_MS);
// The first card is dealt at 3000, so with the base config its timer ends at 63000.
const inKartu = (pile: PileCard[], config = base, initial?: Sense): SessionState =>
  after(ready(pile, config), ...(initial ? [sense(initial, 0)] : []), lanjut(0), tick(3000));
// Passed by tilt with the phone still tilted far back: jeda starts at 5800 and waits for neutral.
const inJeda = (): SessionState =>
  after(inKartu([a, b], base, ON), sense(LOWERED, 4900), lewat('tilt', 5000), tick(5800));
const inJawaban = (pile = [a, b]): SessionState => after(inKartu(pile, showAnswer), benar('tilt', 5000), tick(5800));

const x = card('x', ['Budi']);
const y = card('y', ['Sari']);
const z = card('z');

it('starts waiting with nothing dealt', () => {
  const state = createSession([a, b], base, 0);
  expect(state.phase).toEqual({ name: 'siap', since: 0 });
  expect(state.current).toBeNull();
  expect(state.pile).toHaveLength(2);
  expect(state.results).toEqual([]);
});
it('sends an empty pile straight to the recap', () => {
  expect(createSession([], base, 0).phase).toEqual({ name: 'rekap' });
});
it('starts the countdown with a tick on a tap', () => {
  const { state, effects } = run(ready([a, b]), [lanjut(100)]);
  expect(state.phase).toEqual({ name: 'hitung', endsAt: 3100 });
  expect(cues(effects)).toEqual(['tick']);
});
it('ignores a tap for 400 ms after the ready screen came up, and takes one from then on', () => {
  const fresh = createSession([a, b], base, 1000);
  expect(step(fresh, lanjut(1000))).toEqual({ state: fresh, effects: [] });
  expect(step(fresh, lanjut(1399))).toEqual({ state: fresh, effects: [] });
  expect(after(fresh, lanjut(1399), lanjut(1400)).phase).toEqual({ name: 'hitung', endsAt: 4400 });
});
it('ignores udahan for 400 ms after the ready screen came up, and takes it from then on', () => {
  const fresh = createSession([a, b], base, 1000);
  expect(step(fresh, udahan(1000))).toEqual({ state: fresh, effects: [] });
  expect(step(fresh, udahan(1399))).toEqual({ state: fresh, effects: [] });
  expect(after(fresh, udahan(1400)).phase).toEqual({ name: 'rekap' });
  const next = after(inJawaban(), lanjut(9000), udahan(9399));
  expect(next.phase).toEqual({ name: 'siap', since: 9000 });
  expect(after(next, udahan(9400)).phase).toEqual({ name: 'rekap' });
});
it('ignores an answer by hand for 400 ms on a card that a tap uncovered, and never one by tilt', () => {
  const shown = after(inJeda(), lanjut(6000));
  for (const answer of [benar, lewat]) {
    for (const source of ['button', 'key'] as const) {
      expect(step(shown, answer(source, 6000))).toEqual({ state: shown, effects: [] });
      expect(step(shown, answer(source, 6399))).toEqual({ state: shown, effects: [] });
      expect(after(shown, answer(source, 6400)).phase.name).toBe('kilas');
    }
    expect(after(shown, answer('tilt', 6000)).phase.name).toBe('kilas');
  }
  expect(after(shown, udahan(6000)).phase.name).toBe('rekap');
});
it('takes an answer by hand at once on a card that came up in any other way', () => {
  const passed = after(inKartu([a, b]), lewat('button', 5000), tick(5800));
  const posed = after(inKartu([a, b], base, ON), benar('button', 5000), tick(5800));
  const flashed = after(inKartu([a, b], { ...base, jeda: false }), lewat('button', 5000));
  const cards: [string, SessionState, shownAt: number][] = [
    ['the countdown', inKartu([a, b]), 3000],
    ['a cover that ran out', after(passed, tick(8800)), 8800],
    ['a cover that the pose ended', after(posed, tick(6400)), 6400],
    ['a flash without a cover', after(flashed, tick(5800)), 5800],
    ['a paused card', after(inJeda(), lanjut(6000), hidden(6100), lanjut(7000), tick(10000)), 10000],
  ];
  for (const [how, state, shownAt] of cards) {
    expect(state.phase, how).toMatchObject({ name: 'kartu', since: shownAt });
    for (const source of ['button', 'key'] as const) {
      expect(after(state, benar(source, shownAt)).phase.name, how).toBe('kilas');
    }
  }
});
it('ignores the second tap of a double tap on the answer', () => {
  const next = after(inJawaban(), lanjut(9000), lanjut(9150));
  expect(next.phase).toEqual({ name: 'siap', since: 9000 });
  expect(after(next, lanjut(9400)).phase.name).toBe('hitung');
});
it('counts 3, 2, 1 and deals', () => {
  const { state, effects } = run(ready([a, b]), [
    lanjut(100),
    tick(1100),
    tick(1150),
    tick(2100),
    tick(3100),
  ]);
  expect(cues(effects)).toEqual(['tick', 'tick', 'tick']);
  expect(state.phase).toEqual({ name: 'kartu', since: 3100, endsAt: 63100 });
  expect(state.current).toEqual(a);
  expect(state.pile).toEqual([b]);
  expect(effects.at(-1)).toEqual({ type: 'calibrate', as: 'base' });
  expect(calibrations(effects)).toBe(1);
});
it('starts the countdown once the forehead pose is held for 0.6 s', () => {
  const before = after(createSession([a, b], base, 0), sense(ON, 1000), tick(1599));
  expect(before.phase.name).toBe('siap');
  expect(after(before, tick(1600)).phase).toEqual({ name: 'hitung', endsAt: 4600 });
});
it('still needs 0.6 s in siap when the pose was held before it', () => {
  const before = after(
    ready([a, b], showAnswer),
    lanjut(0),
    sense(ON, 2000),
    tick(3000),
    benar('button', 5000),
    tick(5800),
    lanjut(10000),
    tick(10599),
  );
  expect(before.phase).toEqual({ name: 'siap', since: 10000 });
  expect(after(before, tick(10600)).phase.name).toBe('hitung');
});
it('restarts the hold when the pose is lost', () => {
  const before = after(
    createSession([a, b], base, 0),
    sense(ON, 1000),
    sense({ ...ON, upright: false }, 1400),
    sense(ON, 1500),
    tick(2099),
  );
  expect(before.phase.name).toBe('siap');
  expect(after(before, tick(2100)).phase.name).toBe('hitung');
});
it('starts only on a tap without a sensor', () => {
  const state = after(createSession([a, b], base, 0), sense({ ...ON, sensor: false }, 0), tick(5000));
  expect(state.phase).toEqual({ name: 'siap', since: 0 });
});
it('records and flashes benar', () => {
  const { state, effects } = run(inKartu([a, b]), [benar('tilt', 5000)]);
  expect(state.phase).toEqual({ name: 'kilas', outcome: 'benar', via: 'tilt', endsAt: 5800 });
  expect(state.results).toEqual([{ card: a, outcome: 'benar', player: null }]);
  expect(cues(effects)).toEqual(['benar']);
});
it('records and flashes lewat', () => {
  const { state, effects } = run(inKartu([a, b]), [lewat('key', 5000)]);
  expect(state.phase).toEqual({ name: 'kilas', outcome: 'lewat', via: 'key', endsAt: 5800 });
  expect(state.results).toEqual([{ card: a, outcome: 'lewat', player: null }]);
  expect(cues(effects)).toEqual(['lewat']);
});
it('resolves the card when its timer runs out', () => {
  const before = after(inKartu([a, b]), tick(62999));
  expect(before.phase.name).toBe('kartu');
  const { state, effects } = run(before, [tick(63000)]);
  expect(state.phase).toEqual({ name: 'kilas', outcome: 'waktu-abis', via: 'timer', endsAt: 63800 });
  expect(cues(effects).at(-1)).toBe('waktu-abis');
});
it('ticks once for each of the last ten seconds', () => {
  const ticks = Array.from({ length: 44 }, (_, i) => tick(52000 + i * 250));
  expect(ticks.at(-1)?.now).toBe(62750);
  expect(cues(run(inKartu([a, b]), ticks).effects)).toEqual(Array(10).fill('tick'));
});
it('never expires a card without a timer', () => {
  const { state, effects } = run(inKartu([a, b], noTimer), [tick(600000)]);
  expect(state.phase).toEqual({ name: 'kartu', since: 3000, endsAt: null });
  expect(cues(effects)).toEqual([]);
});
it('times out once on a late tick, with no backlog', () => {
  const { state, effects } = run(inKartu([a, b]), [tick(200000)]);
  expect(state.phase).toEqual({ name: 'kilas', outcome: 'waktu-abis', via: 'timer', endsAt: 200800 });
  expect(cues(effects)).toEqual(['waktu-abis']);
});
it('ignores a second outcome during the flash', () => {
  const state = after(inKartu([a, b]), benar('tilt', 5000), lewat('button', 5001), benar('key', 5002));
  expect(state.results).toHaveLength(1);
});
it('changes nothing on events that do not belong to the phase', () => {
  const siap = ready([a, b]);
  const cases: [SessionState, SessionEvent][] = [
    [inKartu([a, b]), lanjut(5000)],
    [siap, benar('button', 100)],
    [after(siap, lanjut(0)), benar('button', 100)],
    [inJawaban(), lewat('button', 6000)],
  ];
  for (const [state, event] of cases) {
    const result = step(state, event);
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([]);
  }
});
it('shows the answer 0.8 s after benar', () => {
  const before = after(inKartu([a, b], showAnswer), benar('tilt', 5000), tick(5799));
  expect(before.phase.name).toBe('kilas');
  const state = after(before, tick(5800));
  expect(state.phase).toEqual({ name: 'jawaban' });
  expect(state.current).toEqual(a);
});
it('goes from the answer screen to the next round', () => {
  const siap = after(inJawaban(), lanjut(9000));
  expect(siap.phase).toEqual({ name: 'siap', since: 9000 });
  expect(siap.current).toBeNull();
  const state = after(siap, lanjut(9400), tick(12400));
  expect(state.phase.name).toBe('kartu');
  expect(state.current).toEqual(b);
});
it('goes from the answer screen to the recap after the last card', () => {
  expect(hasNext(inJawaban())).toBe(true);
  const last = inJawaban([a]);
  expect(last.phase.name).toBe('jawaban');
  expect(hasNext(last)).toBe(false);
  expect(after(last, lanjut(9000)).phase).toEqual({ name: 'rekap' });
});
it('shows the next card right after a lewat flash with jeda off', () => {
  const { state, effects } = run(inKartu([a, b], { ...base, jeda: false }), [lewat('tilt', 5000), tick(5800)]);
  expect(state.phase).toEqual({ name: 'kartu', since: 5800, endsAt: 65800 });
  expect(state.current).toEqual(b);
  expect(calibrations(effects)).toBe(0);
});
it('ends the session after lewat on the last card', () => {
  expect(after(inKartu([a]), lewat('tilt', 5000), tick(5800)).phase).toEqual({ name: 'rekap' });
});
it('waits 1.5 s in jeda after a tilt when the phone is near neutral', () => {
  const jeda = after(inKartu([a, b], base, ON), lewat('tilt', 5000), tick(5800));
  expect(jeda.phase).toEqual(cover('neutral', { uprightSince: 5800, endsAt: 7300 }));
  expect(jeda.current).toBeNull();
  const before = after(jeda, tick(7299));
  expect(before.phase.name).toBe('jeda');
  const state = after(before, tick(7300));
  expect(state.phase).toEqual({ name: 'kartu', since: 7300, endsAt: 67300 });
  expect(state.current).toEqual(b);
});
it('waits for neutral first in jeda if the phone is still tilted', () => {
  const jeda = inJeda();
  expect(jeda.phase).toEqual(cover('neutral', { lostSince: 5800 }));
  const tilted = after(jeda, tick(9000));
  expect(tilted.phase).toEqual(cover('neutral', { lostSince: 5800, fresh: true }));
  const neutral = after(tilted, sense(ON, 9000));
  expect(neutral.phase).toEqual(cover('neutral', { uprightSince: 9000, fresh: true, endsAt: 10500 }));
  const before = after(neutral, tick(10499));
  expect(before.phase.name).toBe('jeda');
  expect(after(before, tick(10500)).phase.name).toBe('kartu');
});
it('starts the 1.5 s over when the phone leaves neutral during jeda', () => {
  const jeda = after(inKartu([a, b], base, ON), lewat('tilt', 5000), tick(5800));
  expect(jeda.phase).toEqual(cover('neutral', { uprightSince: 5800, endsAt: 7300 }));
  const lowered = after(jeda, sense(LOWERED, 6500));
  expect(lowered.phase).toEqual(cover('neutral', { lostSince: 6500 }));
  const waiting = after(lowered, tick(7300), tick(9000));
  expect(waiting.phase).toEqual(cover('neutral', { lostSince: 6500, fresh: true }));
  expect(after(waiting, lanjut(9000)).current).toEqual(b);
  const raised = after(waiting, sense(ON, 9000));
  expect(raised.phase).toEqual(cover('neutral', { uprightSince: 9000, fresh: true, endsAt: 10500 }));
  const before = after(raised, tick(10499));
  expect(before.phase.name).toBe('jeda');
  const next = after(before, tick(10500));
  expect(next.phase.name).toBe('kartu');
  expect(next.current).toEqual(b);
});
it('lets the 1.5 s run out when the sensor stops during it', () => {
  const jeda = after(inKartu([a, b], base, ON), lewat('tilt', 5000), tick(5800), sense(OFF, 6500));
  expect(jeda.phase).toEqual(cover('neutral', { lostSince: 6500, endsAt: 7300 }));
  expect(after(jeda, tick(7300)).current).toEqual(b);
});
it('waits for the forehead pose in jeda after a button', () => {
  const jeda = after(inKartu([a, b], base, ON), sense(LOWERED, 4900), lewat('button', 5000), tick(5800));
  expect(jeda.phase).toEqual(cover('pose', { lostSince: 5800 }));
  const lowered = after(jeda, tick(6900));
  expect(lowered.phase.name).toBe('jeda');
  const raised = after(lowered, sense(ON, 7000), tick(7599));
  expect(raised.phase.name).toBe('jeda');
  expect(after(raised, tick(7600)).phase.name).toBe('kartu');
});
it('counts the pose from the start of jeda if the phone never left the forehead', () => {
  const jeda = after(inKartu([a, b], base, ON), lewat('button', 5000), tick(5800));
  expect(jeda.phase.name).toBe('jeda');
  const before = after(jeda, tick(6399));
  expect(before.phase.name).toBe('jeda');
  expect(after(before, tick(6400)).phase.name).toBe('kartu');
});
it('lasts 3 s in jeda without a sensor', () => {
  const jeda = after(inKartu([a, b], base, OFF), lewat('button', 5000), tick(5800));
  expect(jeda.phase).toEqual({ name: 'jeda', wait: 'time', since: 5800, endsAt: 8800 });
  const before = after(jeda, tick(8799));
  expect(before.phase.name).toBe('jeda');
  expect(after(before, tick(8800)).phase.name).toBe('kartu');
});
it('lasts 3 s in jeda on a device that was never on a forehead', () => {
  const propped = inKartu([a, b], base, LOWERED);
  for (const source of ['button', 'key', 'tilt'] as const) {
    const jeda = after(propped, lewat(source, 5000), tick(5800));
    expect(jeda.phase).toEqual({ name: 'jeda', wait: 'time', since: 5800, endsAt: 8800 });
    const before = after(jeda, tick(8799));
    expect(before.phase.name).toBe('jeda');
    const next = after(before, tick(8800));
    expect(next.phase.name).toBe('kartu');
    expect(next.current).toEqual(b);
  }
  const timedOut = after(inKartu([a, b], base, LOWERED), tick(63000), tick(63800));
  expect(timedOut.phase).toEqual({ name: 'jeda', wait: 'time', since: 63800, endsAt: 66800 });
  expect(after(timedOut, tick(66800)).current).toEqual(b);
});
it('remembers a pose taken at any time during the card, and only that card', () => {
  const posed = after(inKartu([a, b, card('c')], base, LOWERED), sense(ON, 4000), sense(LOWERED, 4500));
  const jeda = after(posed, lewat('button', 5000), tick(5800));
  expect(jeda.phase).toMatchObject({ name: 'jeda', wait: 'pose' });
  const second = after(jeda, lanjut(6000), lewat('button', 7000), tick(7800));
  expect(second.phase).toMatchObject({ name: 'jeda', wait: 'time' });
});
it('does not wait forever in jeda when the sensor stops', () => {
  const stopped = after(inJeda(), sense(OFF, 7000));
  expect(stopped.phase).toEqual({ name: 'jeda', wait: 'time', since: 5800, endsAt: 10000 });
  const before = after(stopped, tick(9999));
  expect(before.phase.name).toBe('jeda');
  expect(after(before, tick(10000)).phase.name).toBe('kartu');
});
it('trusts a lost sensor over the neutral reading that came with it', () => {
  const state = after(inJeda(), sense({ ...ON, sensor: false }, 7000));
  expect(state.phase).toEqual({ name: 'jeda', wait: 'time', since: 5800, endsAt: 10000 });
});
it('shows the card at once on a tap during jeda', () => {
  const state = after(inJeda(), lanjut(6000));
  expect(state.phase).toEqual({ name: 'kartu', since: 6000, endsAt: 66000, uncovered: true });
  expect(state.current).toEqual(b);
});
it('goes on to the next card by itself after benar by tilt, and asks for a new neutral', () => {
  const jeda = after(inKartu([a, b], base, ON), benar('tilt', 5000), tick(5800));
  expect(jeda.phase).toEqual(cover('neutral', { uprightSince: 5800, endsAt: 7300 }));
  const before = after(jeda, tick(7299));
  expect(before.phase.name).toBe('jeda');
  const { state, effects } = run(before, [tick(7300)]);
  expect(state.phase).toEqual({ name: 'kartu', since: 7300, endsAt: 67300 });
  expect(state.current).toEqual(b);
  expect(effects).toEqual([{ type: 'calibrate', as: 'drift' }]);
});
it('goes on to the next card by itself after waktu abis, and asks for a new neutral', () => {
  const jeda = after(inKartu([a, b], base, ON), tick(63000), tick(63800));
  expect(jeda.phase).toEqual(cover('neutral', { since: 63800, uprightSince: 63800, endsAt: 65300 }));
  const { state, effects } = run(jeda, [tick(65300)]);
  expect(state.phase).toEqual({ name: 'kartu', since: 65300, endsAt: 125300 });
  expect(state.current).toEqual(b);
  expect(effects).toEqual([{ type: 'calibrate', as: 'drift' }]);
});
it('goes on after benar by button once the pose is held for 0.6 s, and asks for a new neutral', () => {
  const jeda = after(inKartu([a, b], base, ON), sense(LOWERED, 4900), benar('button', 5000), tick(5800));
  expect(jeda.phase).toEqual(cover('pose', { lostSince: 5800 }));
  const raised = after(jeda, sense(ON, 7000), tick(7599));
  expect(raised.phase.name).toBe('jeda');
  // Whichever comes first once the time is up, a tick or a reading, ends the cover the same way.
  for (const event of [tick(7600), sense(ON, 7600)]) {
    const { state, effects } = run(raised, [event]);
    expect(state.phase).toEqual({ name: 'kartu', since: 7600, endsAt: 67600 });
    expect(state.current).toEqual(b);
    expect(effects).toEqual([{ type: 'calibrate', as: 'base' }]);
  }
});
it('asks for a new neutral when jeda is ended by lanjut with the phone upright', () => {
  for (const reading of [ON, TILTED]) {
    for (const source of ['tilt', 'button'] as const) {
      const jeda = after(inKartu([a, b], base, ON), sense(reading, 4900), benar(source, 5000), tick(5800));
      const { state, effects } = run(jeda, [lanjut(6000)]);
      expect(state.phase.name).toBe('kartu');
      expect(state.current).toEqual(b);
      expect(effects).toEqual([{ type: 'calibrate', as: 'base' }]);
    }
  }
});
it('does not ask for a new neutral when jeda is ended by lanjut with the phone not upright', () => {
  for (const source of ['tilt', 'button'] as const) {
    const jeda = after(inKartu([a, b], base, ON), sense(LOWERED, 4900), benar(source, 5000), tick(5800));
    const { state, effects } = run(jeda, [lanjut(6000)]);
    expect(state.current).toEqual(b);
    expect(effects).toEqual([]);
  }
});
it('does not ask for a new neutral when lanjut ends a jeda that waits for time, upright or not', () => {
  for (const reading of [OFF, LOWERED, TILTED]) {
    const jeda = after(inKartu([a, b], base, LOWERED), benar('button', 5000), tick(5800), sense(reading, 5900));
    expect(jeda.phase).toMatchObject({ name: 'jeda', wait: 'time' });
    const { state, effects } = run(jeda, [lanjut(6000)]);
    expect(state.current).toEqual(b);
    expect(effects).toEqual([]);
  }
});
it.each([
  ['neutral', 'tilt'],
  ['pose', 'button'],
] as const)('ends a %s wait after 3 s upright near the base, and asks for a new neutral', (wait, source) => {
  const jeda = after(inKartu([a, b], base, ON), sense(NEAR_BASE, 4900), benar(source, 5000), tick(5800));
  expect(jeda.phase).toMatchObject({ name: 'jeda', wait });
  const before = after(jeda, tick(8799));
  expect(before.phase.name).toBe('jeda');
  for (const event of [tick(8800), sense(NEAR_BASE, 8800)]) {
    const { state, effects } = run(before, [event]);
    expect(state.phase).toEqual({ name: 'kartu', since: 8800, endsAt: 68800 });
    expect(state.current).toEqual(b);
    expect(effects).toEqual([{ type: 'calibrate', as: 'drift' }]);
  }
});
it.each([
  ['neutral', 'tilt'],
  ['pose', 'button'],
] as const)('keeps a %s wait up while the phone lingers away from neutral and the base', (wait, source) => {
  const jeda = after(inKartu([a, b], base, ON), sense(TILTED, 4900), benar(source, 5000), tick(5800));
  const early = after(jeda, tick(8799));
  expect(early.phase).toEqual(cover(wait, { uprightSince: 5800 }));
  expect(coverStuck(early, 8799)).toBe(false);
  const { state, effects } = run(early, [tick(8800), sense(TILTED, 8800), tick(60000)]);
  expect(state.phase).toEqual(cover(wait, { uprightSince: 5800 }));
  expect(effects).toEqual([]);
  expect(coverStuck(state, 8800)).toBe(true);
  // Back where this seating started, there is nothing left to wait for.
  const back = run(state, [sense(NEAR_BASE, 60100)]);
  expect(back.state.current).toEqual(b);
  expect(back.effects).toEqual([{ type: 'calibrate', as: 'drift' }]);
});
it('takes a phone that was away for 1 s in one stretch as seated anew', () => {
  const jeda = after(inKartu([a, b], base, ON), sense(TILTED, 4900), benar('tilt', 5000), tick(5800));
  const lowered = after(jeda, sense(LOWERED, 6000));
  // Two short stretches do not add up to a long one.
  const short = after(lowered, sense(TILTED, 6999), sense(LOWERED, 7100), sense(TILTED, 8099), tick(20000));
  expect(short.phase).toEqual(cover('neutral', { uprightSince: 8099 }));

  // Noticed on a tick while it is still away, or on the reading that brings it back.
  expect(after(lowered, tick(6999)).phase).toEqual(cover('neutral', { lostSince: 6000 }));
  expect(after(lowered, tick(7000)).phase).toEqual(cover('neutral', { lostSince: 6000, fresh: true }));
  const seated = after(lowered, sense(TILTED, 7000), tick(9999));
  expect(seated.phase).toEqual(cover('neutral', { uprightSince: 7000, fresh: true }));
  const { state, effects } = run(seated, [tick(10000)]);
  expect(state.current).toEqual(b);
  expect(effects).toEqual([{ type: 'calibrate', as: 'base' }]);
});
it('still counts as seated anew after leaving the pose again for a moment', () => {
  const kartu = inKartu([a, b, card('c')], base, ON);
  const jeda = after(kartu, sense(LOWERED, 4900), benar('tilt', 5000), tick(5800));
  const again = after(jeda, sense(TILTED, 6800), sense(LOWERED, 7000), sense(TILTED, 7100), tick(10099));
  expect(again.phase).toEqual(cover('neutral', { uprightSince: 7100, fresh: true }));
  const { state, effects } = run(again, [tick(10100)]);
  expect(state.current).toEqual(b);
  expect(effects).toEqual([{ type: 'calibrate', as: 'base' }]);
  // It holds for that cover only.
  const next = after(state, sense(ON, 10200), sense(TILTED, 10900), benar('tilt', 11000), tick(11800));
  expect(next.phase).toEqual(cover('neutral', { since: 11800, uprightSince: 11800 }));
});
it('ends a cover that is stuck on lanjut, with a new base', () => {
  const stuck = after(inKartu([a, b], base, ON), sense(TILTED, 4900), benar('tilt', 5000), tick(5800), tick(9000));
  expect(coverStuck(stuck, 9000)).toBe(true);
  const { state, effects } = run(stuck, [lanjut(9000)]);
  expect(state.current).toEqual(b);
  expect(effects).toEqual([{ type: 'calibrate', as: 'base' }]);
});
it('keeps the base after a pose wait in which the phone never left the forehead', () => {
  const jeda = after(inKartu([a, b], base, ON), benar('button', 5000), tick(5800));
  const { state, effects } = run(jeda, [tick(6400)]);
  expect(state.current).toEqual(b);
  expect(effects).toEqual([{ type: 'calibrate', as: 'drift' }]);
});
it('turns a stuck cover into one that ends by time when the sensor stops', () => {
  const stuck = after(inKartu([a, b], base, ON), sense(TILTED, 4900), benar('tilt', 5000), tick(5800), tick(9000));
  const silent = after(stuck, sense(OFF, 9500));
  expect(silent.phase).toEqual({ name: 'jeda', wait: 'time', since: 5800, endsAt: 12500 });
  const { state, effects } = run(silent, [tick(12500)]);
  expect(state.current).toEqual(b);
  expect(effects).toEqual([]);
});
it('hears about the base only from a sensor, and notices when just that changes', () => {
  const kartu = inKartu([a, b], base, TILTED);
  expect(after(kartu, sense(NEAR_BASE, 4000)).sense).toEqual(NEAR_BASE);
  expect(after(kartu, sense({ ...ON, sensor: false }, 4000)).sense).toEqual(OFF);
});
it('starts the 3 s upright over when the phone leaves upright during jeda', () => {
  for (const source of ['tilt', 'button'] as const) {
    const jeda = after(inKartu([a, b], base, ON), sense(TILTED, 4900), benar(source, 5000), tick(5800));
    const back = after(jeda, sense(LOWERED, 7800), tick(8800), sense(TILTED, 9000), tick(11999));
    expect(back.phase.name).toBe('jeda');
    const { state, effects } = run(back, [tick(12000)]);
    expect(state.current).toEqual(b);
    expect(effects).toEqual([{ type: 'calibrate', as: 'base' }]);
  }
});
it('starts the 3 s upright over when the sensor stops for a moment during jeda', () => {
  const jeda = after(inKartu([a, b], base, ON), benar('tilt', 5000), tick(5800), sense(OFF, 6500));
  const back = after(jeda, sense(NEAR_BASE, 7000), tick(9999));
  expect(back.phase.name).toBe('jeda');
  expect(after(back, tick(10000)).current).toEqual(b);
});
it('does not count time near neutral while the phone is not upright', () => {
  const sideways: Sense = { ...ON, upright: false };
  const jeda = after(inKartu([a, b], base, ON), sense(sideways, 4900), benar('tilt', 5000), tick(5800));
  const waiting = after(jeda, tick(7300), sense(sideways, 7400), tick(9000));
  expect(waiting.phase.name).toBe('jeda');
  const raised = after(waiting, sense(ON, 10000), tick(11499));
  expect(raised.phase.name).toBe('jeda');
  expect(after(raised, tick(11500)).current).toEqual(b);
});
it('returns the same state in jeda when nothing changed', () => {
  for (const reading of [ON, TILTED, LOWERED]) {
    for (const source of ['tilt', 'button'] as const) {
      const jeda = after(inKartu([a, b], base, ON), sense(reading, 4900), benar(source, 5000), tick(5800));
      expect(step(jeda, tick(6000)).state).toBe(jeda);
      expect(step(jeda, sense({ ...reading }, 6000)).state).toBe(jeda);
    }
  }
});
it('does not ask for a new neutral when jeda runs out without a sensor', () => {
  const jeda = after(inKartu([a, b]), benar('button', 5000), tick(5800));
  expect(jeda.phase).toEqual({ name: 'jeda', wait: 'time', since: 5800, endsAt: 8800 });
  const { state, effects } = run(jeda, [tick(8800)]);
  expect(state.phase.name).toBe('kartu');
  expect(state.current).toEqual(b);
  expect(effects).toEqual([]);
});
it('stays in jeda for as long as the phone is neither near neutral nor upright', () => {
  const jeda = after(inKartu([a, b], base, ON), sense(LOWERED, 4900), benar('tilt', 5000), tick(5800));
  const state = after(jeda, ...Array.from({ length: 240 }, (_, i) => tick(6050 + i * 250)));
  expect(state.phase).toEqual(cover('neutral', { lostSince: 5800, fresh: true }));
});
it('goes from the benar flash straight to the next card with jeda off', () => {
  const flash = after(inKartu([a, b], { ...base, jeda: false }, ON), benar('tilt', 5000));
  const { state, effects } = run(flash, [tick(5800)]);
  expect(state.phase).toEqual({ name: 'kartu', since: 5800, endsAt: 65800 });
  expect(state.current).toEqual(b);
  expect(effects).toEqual([]);
});
it('ends the session after benar on the last card', () => {
  expect(after(inKartu([a], base, ON), benar('tilt', 5000), tick(5800)).phase).toEqual({ name: 'rekap' });
});
it('jawaban: stops on the answer after benar and waktu abis, never after lewat', () => {
  const kartu = inKartu([a, b], showAnswer, ON);
  const guessed = after(kartu, benar('tilt', 5000), tick(5800));
  expect(guessed.phase).toEqual({ name: 'jawaban' });
  expect(after(guessed, lanjut(9000)).phase).toEqual({ name: 'siap', since: 9000 });
  expect(after(kartu, tick(63000), tick(63800)).phase).toEqual({ name: 'jawaban' });
  expect(after(kartu, lewat('tilt', 5000), tick(5800)).phase.name).toBe('jeda');
});
it('ends from every phase on udahan', () => {
  const siap = ready([a, b]);
  const kartu = inKartu([a, b]);
  const phases = {
    siap,
    hitung: after(siap, lanjut(0)),
    kartu,
    kilas: after(kartu, benar('tilt', 5000)),
    jeda: inJeda(),
    jawaban: inJawaban(),
  };
  for (const [name, state] of Object.entries(phases)) {
    expect(state.phase.name).toBe(name);
    const { state: ended, effects } = run(state, [udahan(9000)]);
    expect(ended).toEqual({ ...state, phase: { name: 'rekap' } });
    expect(effects).toEqual([]);
  }
  const ended = after(kartu, udahan(9000));
  expect(ended.results).toEqual([]);
  expect(keys(unguessed(ended))).toEqual(['a', 'b']);
});
it('ignores everything in the recap', () => {
  const rekap = after(inKartu([a, b]), udahan(4000));
  const events = [
    tick(5000),
    sense(ON, 5000),
    benar('tilt', 5000),
    lewat('tilt', 5000),
    lanjut(5000),
    udahan(5000),
    hidden(5000),
  ];
  for (const event of events) {
    const result = step(rekap, event);
    expect(result.state).toBe(rekap);
    expect(result.effects).toEqual([]);
  }
});
it('pauses the card behind siap when the page is hidden', () => {
  const paused = after(inKartu([a, b]), hidden(20000));
  expect(paused.phase).toEqual({ name: 'siap', since: 20000 });
  expect(paused.current).toEqual(a);
  expect(paused.resume).toEqual({ remainingMs: 43000 });
  const { state, effects } = run(paused, [lanjut(30000), tick(33000)]);
  expect(state.phase).toEqual({ name: 'kartu', since: 33000, endsAt: 76000 });
  expect(state.current).toEqual(a);
  expect(state.pile).toEqual([b]);
  expect(state.resume).toBeNull();
  expect(calibrations(effects)).toBe(1);
});
it('pauses a card without a timer the same way', () => {
  const paused = after(inKartu([a, b], noTimer), hidden(20000));
  expect(paused.resume).toEqual({ remainingMs: null });
  const state = after(paused, lanjut(30000), tick(33000));
  expect(state.phase).toEqual({ name: 'kartu', since: 33000, endsAt: null });
  expect(state.current).toEqual(a);
});
it('pauses a card up to its last millisecond', () => {
  expect(after(inKartu([a, b]), hidden(62999)).resume).toEqual({ remainingMs: 1 });
});
it('times out a card whose time had run out before the page was hidden', () => {
  for (const now of [63000, 70000]) {
    const { state, effects } = run(inKartu([a, b], showAnswer, ON), [hidden(now)]);
    expect(state.phase).toEqual({ name: 'jawaban' });
    expect(state.current).toEqual(a);
    expect(state.resume).toBeNull();
    expect(state.results).toEqual([{ card: a, outcome: 'waktu-abis', player: null }]);
    expect(effects.at(-1)).toEqual({ type: 'cue', cue: 'waktu-abis' });
    expect(effects).toHaveLength(1);
  }
});
it('moves on without the answer from a card whose time had run out before the page was hidden', () => {
  const { state, effects } = run(inKartu([a, b], base, ON), [hidden(70000)]);
  expect(state.phase).toEqual({ name: 'siap', since: 70000 });
  expect(state.current).toBeNull();
  expect(state.resume).toBeNull();
  expect(state.results.map((result) => result.outcome)).toEqual(['waktu-abis']);
  expect(cues(effects)).toEqual(['waktu-abis']);
  expect(after(state, tick(71000)).phase.name).toBe('siap');
  const next = after(state, lanjut(80000), tick(83000));
  expect(next.phase).toEqual({ name: 'kartu', since: 83000, endsAt: 143000 });
  expect(next.current).toEqual(b);
  expect(after(inKartu([a], base, ON), hidden(70000)).phase).toEqual({ name: 'rekap' });
});
it('keeps the paused card when the page is hidden again during its countdown', () => {
  const state = after(inKartu([a, b]), hidden(20000), lanjut(30000), hidden(31000));
  expect(state.phase).toEqual({ name: 'siap', since: 31000 });
  expect(state.current).toEqual(a);
  expect(state.resume).toEqual({ remainingMs: 43000 });
});
it('goes back to siap when hidden during the countdown', () => {
  const state = after(ready([a, b]), lanjut(0), hidden(1000));
  expect(state.phase).toEqual({ name: 'siap', since: 1000 });
  expect(state.current).toBeNull();
});
it('never shows the next card when hidden during a flash', () => {
  for (const jeda of [true, false]) {
    for (const answer of [benar, lewat]) {
      const answered = after(inKartu([a, b], { ...base, jeda }), answer('tilt', 5000), hidden(5300));
      expect(answered.phase).toEqual({ name: 'siap', since: 5300 });
      expect(answered.current).toBeNull();
      expect(answered.pile).toEqual([b]);
      const next = after(answered, lanjut(6000), tick(9000));
      expect(next.phase.name).toBe('kartu');
      expect(next.current).toEqual(b);
    }
  }
  expect(after(inKartu([a, b], showAnswer), benar('tilt', 5000), hidden(5300)).phase).toEqual({ name: 'jawaban' });
  expect(after(inKartu([a]), lewat('tilt', 5000), hidden(5300)).phase).toEqual({ name: 'rekap' });
});
it('goes back to siap when hidden during jeda', () => {
  const state = after(inJeda(), hidden(6000));
  expect(state.phase).toEqual({ name: 'siap', since: 6000 });
  const next = after(state, lanjut(6400), tick(9400));
  expect(next.phase.name).toBe('kartu');
  expect(next.current).toEqual(b);
});
it('changes nothing when hidden elsewhere', () => {
  for (const state of [createSession([a, b], base, 0), inJawaban(), createSession([], base, 0)]) {
    const result = step(state, hidden(9000));
    expect(result.state).toBe(state);
    expect(result.effects).toEqual([]);
  }
});
it('needs a new forehead pose after the page was hidden mid-card', () => {
  const paused = after(inKartu([a, b], base, ON), hidden(20000), tick(20600), tick(30000));
  expect(paused.phase).toEqual({ name: 'siap', since: 20000 });
  const raised = after(paused, sense({ ...ON, upright: false }, 30100), sense(ON, 30200), tick(30799));
  expect(raised.phase.name).toBe('siap');
  expect(after(raised, tick(30800)).phase.name).toBe('hitung');
});
it('needs a new forehead pose after the page was hidden in any other phase', () => {
  const siap = after(ready([a, b]), sense(ON, 0));
  const flash = after(inKartu([a, b], base, ON), lewat('tilt', 5000));
  const phases = {
    hitung: after(siap, lanjut(0)),
    kilas: flash,
    jeda: after(flash, tick(5800)),
  };
  for (const [name, state] of Object.entries(phases)) {
    expect(state.phase.name).toBe(name);
    const waiting = after(state, hidden(6000), tick(6600));
    expect(waiting.phase).toEqual({ name: 'siap', since: 6000 });
    expect(waiting.sense).toEqual(ON);
  }
});
it('does not take a repeated upright reading for a new pose', () => {
  // Before a neutral exists, being upright is the whole pose, so TILTED does not leave it.
  const forgotten = after(createSession([a, b], base, 0), sense(ON, 1000), hidden(1100));
  const state = after(forgotten, sense(TILTED, 21000));
  expect(state.sense).toEqual(TILTED);
  expect(state.poseSince).toBeNull();
  expect(after(state, tick(30000)).phase.name).toBe('siap');
});
it('counts the pose from the start of jeda when it was forgotten but never left', () => {
  const kartu = after(inKartu([a, b], base, ON), hidden(20000), lanjut(30000), tick(33000));
  const jeda = after(kartu, lewat('key', 35000), tick(35800));
  expect(jeda.phase).toEqual(cover('pose', { since: 35800, uprightSince: 35800 }));
  const before = after(jeda, tick(36399));
  expect(before.phase.name).toBe('jeda');
  const state = after(before, tick(36400));
  expect(state.phase.name).toBe('kartu');
  expect(state.current).toEqual(b);
});
it('does not start from a pose taken before the page was hidden in siap', () => {
  const state = after(createSession([a, b], base, 0), sense(ON, 1000), hidden(1100), tick(20000));
  expect(state.phase).toEqual({ name: 'siap', since: 0 });
  expect(step(state, hidden(21000)).state).toBe(state);
});
it('does not count upright time without a sensor toward the hold', () => {
  const blind = after(createSession([a, b], base, 0), sense({ ...ON, sensor: false }, 0));
  expect(blind.sense).toEqual(OFF);
  const before = after(blind, sense(ON, 5000), tick(5599));
  expect(before.phase.name).toBe('siap');
  expect(after(before, tick(5600)).phase.name).toBe('hitung');
});
it('returns the same state for a sense event that repeats the last one', () => {
  const state = inKartu([a, b], base, ON);
  expect(step(state, sense({ ...ON }, 4000)).state).toBe(state);
});
it('starts the first countdown from upright alone, before any neutral was measured', () => {
  const before = after(createSession([a, b], base, 0), sense(TILTED, 1000), tick(1599));
  expect(before.phase.name).toBe('siap');
  expect(before.calibrated).toBe(false);
  const started = after(before, tick(1600));
  expect(started.phase).toEqual({ name: 'hitung', endsAt: 4600 });
  const shown = after(started, tick(4600));
  expect(shown.calibrated).toBe(true);
  expect(shown.poseSince).toBeNull();
});
it('keeps a pose that is near neutral when the neutral is measured', () => {
  const shown = after(createSession([a, b], base, 0), sense(ON, 1000), tick(1600), tick(4600));
  expect(shown.calibrated).toBe(true);
  expect(shown.poseSince).toBe(1000);
});
it('does not take a lowered but upright phone for a forehead in jeda', () => {
  const lowered = after(inKartu([a, b], base, ON), sense(TILTED, 4000), lewat('button', 5000), tick(5800));
  expect(lowered.phase).toEqual(cover('pose', { uprightSince: 5800 }));
  const waiting = after(lowered, ...Array.from({ length: 20 }, (_, i) => tick(5900 + i * 100)));
  expect(waiting.phase.name).toBe('jeda');
  const raised = after(waiting, sense(ON, 8000), tick(8599));
  expect(raised.phase.name).toBe('jeda');
  const next = after(raised, tick(8600));
  expect(next.phase.name).toBe('kartu');
  expect(next.current).toEqual(b);
});
it('does not start a countdown while the phone is lowered but upright', () => {
  const answered = after(inKartu([a, b], showAnswer, ON), benar('tilt', 5000), tick(5800), sense(TILTED, 6000));
  const waiting = after(answered, lanjut(9000), ...Array.from({ length: 50 }, (_, i) => tick(9100 + i * 100)));
  expect(waiting.phase).toEqual({ name: 'siap', since: 9000 });
});
it('named: starts the next player from raising the phone, without a tap', () => {
  const answered = after(inKartu([x, y, z], named, ON), benar('tilt', 5000), tick(5800), sense(TILTED, 7000));
  const waiting = after(answered, lanjut(9000), tick(11000));
  expect(waiting.phase).toEqual({ name: 'siap', since: 9000 });
  const raised = after(waiting, sense(ON, 12000), tick(12599));
  expect(raised.phase.name).toBe('siap');
  expect(after(raised, tick(12600)).phase).toEqual({ name: 'hitung', endsAt: 15600 });
});
it('named: never gives the first player their own card', () => {
  const state = inKartu([x, y, z], named);
  expect(currentPlayer(state)).toBe('Budi');
  expect(state.current?.key).toBe('y');
  expect(keys(state.pile)).toEqual(['x', 'z']);
});
it('named: moves the turn on after the answer', () => {
  const state = after(
    inKartu([x, y, z], named),
    benar('button', 5000),
    tick(5800),
    lanjut(9000),
    lanjut(9400),
    tick(12400),
  );
  expect(state.results[0]?.player).toBe('Budi');
  expect(currentPlayer(state)).toBe('Sari');
  expect(state.current?.key).toBe('x');
});
it('named: keeps the turn on lewat', () => {
  const state = after(inKartu([x, y, z], named), lewat('button', 5000), tick(5800), lanjut(5900));
  expect(currentPlayer(state)).toBe('Budi');
  expect(state.current?.key).toBe('z');
});
it('named: passes the turn on lewat with nothing left for that player', () => {
  const kartu = inKartu([y, x], named);
  expect(kartu.current?.key).toBe('y');
  const state = after(kartu, lewat('button', 5000), tick(5800));
  expect(state.phase).toEqual({ name: 'siap', since: 5800 });
  expect(currentPlayer(state)).toBe('Sari');
  expect(state.current).toBeNull();
});
it('named: needs a new forehead pose or a tap after lewat passes the turn', () => {
  const passed = after(inKartu([y, x], named, ON), lewat('button', 5000), tick(5800));
  expect(currentPlayer(passed)).toBe('Sari');
  const waiting = after(passed, tick(6400), tick(9000));
  expect(waiting.phase).toEqual({ name: 'siap', since: 5800 });
  const raised = after(waiting, sense({ ...ON, upright: false }, 9100), sense(ON, 9200), tick(9799));
  expect(raised.phase.name).toBe('siap');
  expect(after(raised, tick(9800)).phase.name).toBe('hitung');
  expect(after(waiting, lanjut(9100)).phase.name).toBe('hitung');
});
it('named: needs a new forehead pose after the answer screen passes the turn', () => {
  const answered = after(inKartu([x, y, z], named, ON), benar('button', 5000), tick(5800));
  const waiting = after(answered, lanjut(9000), tick(9600), tick(12000));
  expect(waiting.phase).toEqual({ name: 'siap', since: 9000 });
  const raised = after(waiting, sense(LOWERED, 12100), sense(ON, 12200), tick(12799));
  expect(raised.phase.name).toBe('siap');
  expect(after(raised, tick(12800)).phase.name).toBe('hitung');
});
it('named: does not stall in jeda after a turn that was started by a tap', () => {
  const kartu = inKartu([y, x, card('w', ['Budi'])], named, ON);
  const next = after(kartu, lewat('button', 5000), tick(5800), lanjut(9000), tick(12000));
  expect(currentPlayer(next)).toBe('Sari');
  expect(next.current?.key).toBe('x');
  const before = after(next, lewat('button', 14000), tick(14800), tick(15399));
  expect(before.phase.name).toBe('jeda');
  const state = after(before, tick(15400));
  expect(state.phase.name).toBe('kartu');
  expect(state.current?.key).toBe('w');
});
it('named: skips a player with no eligible card at the start', () => {
  expect(createSession([x], named, 0).turn).toBe(1);
});
it('named: ends when nobody can receive what is left', () => {
  expect(createSession([card('x', ['Budi', 'Sari'])], named, 0).phase).toEqual({ name: 'rekap' });
});
it('named: stops on the answer after benar also with jawaban off', () => {
  const state = after(inKartu([x, y, z], { ...named, jawaban: false }), benar('tilt', 5000), tick(5800));
  expect(state.phase).toEqual({ name: 'jawaban' });
});
it('gives a turn the time of one card with named players, and `turnSeconds` without', () => {
  expect(turnBudgetMs({ ...named, turnSeconds: 90 })).toBe(60000);
  expect(turnBudgetMs({ ...named, secondsPerCard: null, turnSeconds: 90 })).toBeNull();
  expect(turnBudgetMs({ ...base, turnSeconds: 90 })).toBe(90000);
  expect(turnBudgetMs(base)).toBeNull();
});
it('turn time: a card takes its time off the turn, and the next one ends with the turn', () => {
  const flash = after(inKartu([a, b], turnOf60), benar('button', 23000));
  expect(flash.turnLeftMs).toBe(40000);
  const next = after(flash, tick(23800));
  expect(next.phase).toEqual({ name: 'kartu', since: 23800, endsAt: 63800 });
  expect(next.current).toEqual(b);
});
it('turn time: a card gets its own time in full while the turn has more', () => {
  const next = after(inKartu([a, b], { ...turnOf60, secondsPerCard: 30 }), benar('button', 23000), tick(23800));
  expect(next.phase).toEqual({ name: 'kartu', since: 23800, endsAt: 53800 });
});
it('turn time: ends a card that has no timer of its own', () => {
  const kartu = inKartu([a, b], { ...turnOf60, secondsPerCard: null });
  expect(kartu.phase).toEqual({ name: 'kartu', since: 3000, endsAt: 63000 });
  expect(after(kartu, tick(62999)).phase.name).toBe('kartu');
  const flash = after(kartu, tick(63000));
  expect(flash.phase).toEqual({ name: 'kilas', outcome: 'waktu-abis', via: 'timer', endsAt: 63800 });
  expect(flash.turnLeftMs).toBe(0);
});
it('turn time: ends the turn when less than 5 s is left after a card', () => {
  for (const answer of [benar, lewat]) {
    const flash = after(inKartu([a, b], turnOf60), answer('button', 58001));
    expect(flash.turnLeftMs).toBe(4999);
    const siap = after(flash, tick(58801));
    expect(siap.phase).toEqual({ name: 'siap', since: 58801 });
    expect(siap.handover).toBe(true);
    expect(siap.turnLeftMs).toBe(60000);
    expect(siap.current).toBeNull();
    expect(siap.pile).toEqual([b]);
  }
});
it('turn time: goes on to the next card with exactly 5 s left', () => {
  const next = after(inKartu([a, b], turnOf60), benar('button', 58000), tick(58800));
  expect(next.phase).toEqual({ name: 'kartu', since: 58800, endsAt: 63800 });
  expect(next.current).toEqual(b);
  expect(next.handover).toBe(false);
});
it('turn time: shows the answer first when it is asked for, and hands over only when the turn is spent', () => {
  const kartu = inKartu([a, b], { ...turnOf60, jawaban: true });
  const spent = after(kartu, benar('button', 60000), tick(60800));
  expect(spent.phase).toEqual({ name: 'jawaban' });
  expect(spent.handover).toBe(false);
  const handedOver = after(spent, lanjut(70000));
  expect(handedOver.phase).toEqual({ name: 'siap', since: 70000 });
  expect(handedOver.handover).toBe(true);
  expect(handedOver.turnLeftMs).toBe(60000);

  const unspent = after(kartu, benar('button', 23000), tick(23800));
  expect(unspent.phase).toEqual({ name: 'jawaban' });
  const sameTurn = after(unspent, lanjut(30000));
  expect(sameTurn.phase).toEqual({ name: 'siap', since: 30000 });
  expect(sameTurn.handover).toBe(false);
  expect(sameTurn.turnLeftMs).toBe(40000);
});
it('turn time: the hand-over is over once a card comes up', () => {
  const siap = after(inKartu([a, b], turnOf60), tick(63000), tick(63800));
  expect(siap.handover).toBe(true);
  const hitung = after(siap, lanjut(70000));
  expect(hitung.phase.name).toBe('hitung');
  expect(hitung.handover).toBe(true);
  const kartu = after(hitung, tick(73000));
  expect(kartu.phase.name).toBe('kartu');
  expect(kartu.handover).toBe(false);
});
it('turn time: still hands over after the page was hidden during the countdown', () => {
  const siap = after(inKartu([a, b], turnOf60), tick(63000), tick(63800), lanjut(70000), hidden(71000));
  expect(siap.phase).toEqual({ name: 'siap', since: 71000 });
  expect(siap.handover).toBe(true);
  expect(siap.turnLeftMs).toBe(60000);
});
it('turn time: hands over when the page is hidden during the flash of a spent turn', () => {
  const siap = after(inKartu([a, b], turnOf60), benar('button', 60000), hidden(60300));
  expect(siap.phase).toEqual({ name: 'siap', since: 60300 });
  expect(siap.handover).toBe(true);
  expect(siap.turnLeftMs).toBe(60000);
  expect(siap.current).toBeNull();
  expect(siap.pile).toEqual([b]);
});
it('turn time: needs a new forehead pose after the turn is handed over', () => {
  // The time runs out with the phone still on the forehead of the one who has to pass it on.
  const siap = after(inKartu([a, b], turnOf60, ON), tick(63000), tick(63800));
  const waiting = after(siap, tick(64400), tick(70000));
  expect(waiting.phase).toEqual({ name: 'siap', since: 63800 });
  const raised = after(waiting, sense(LOWERED, 70100), sense(ON, 72000), tick(72599));
  expect(raised.phase.name).toBe('siap');
  expect(after(raised, tick(72600)).phase.name).toBe('hitung');
});
it('turn time: goes to the recap when it runs out on the last card', () => {
  const state = after(inKartu([a], turnOf60), tick(63000), tick(63800));
  expect(state.phase).toEqual({ name: 'rekap' });
  expect(state.results).toEqual([{ card: a, outcome: 'waktu-abis', player: null }]);
});
it('turn time: an answer at the very end of the time is the only result', () => {
  const state = after(inKartu([a, b], turnOf60), benar('button', 63000), tick(63000));
  expect(state.results).toEqual([{ card: a, outcome: 'benar', player: null }]);
});
it('turn time: only a card on the screen takes any', () => {
  const steps = (state: SessionState, ...events: SessionEvent[]) =>
    events.map((event) => {
      state = step(state, event).state;
      return [state.phase.name, state.turnLeftMs];
    });
  const kartu = inKartu([a, b], { ...turnOf60, jeda: true, jawaban: true });
  expect(steps(kartu, benar('button', 23000), tick(23800), lanjut(90000), lanjut(200000), tick(203000))).toEqual([
    ['kilas', 40000],
    ['jawaban', 40000],
    ['siap', 40000],
    ['hitung', 40000],
    ['kartu', 40000],
  ]);
  expect(steps(kartu, lewat('button', 23000), tick(23800), tick(26800))).toEqual([
    ['kilas', 40000],
    ['jeda', 40000],
    ['kartu', 40000],
  ]);
});
it('turn time: stands still while the page is hidden', () => {
  const paused = after(inKartu([a, b], turnOf60), hidden(18000));
  expect(paused.turnLeftMs).toBe(45000);
  expect(paused.resume).toEqual({ remainingMs: 45000 });
  const shown = after(paused, lanjut(30000), tick(33000));
  expect(shown.phase).toEqual({ name: 'kartu', since: 33000, endsAt: 78000 });
  expect(after(shown, benar('button', 43000)).turnLeftMs).toBe(35000);
});
it('named: the clock keeps running after lewat', () => {
  const next = after(inKartu([x, y, z], named), lewat('button', 23000), tick(23800), lanjut(24000));
  expect(currentPlayer(next)).toBe('Budi');
  expect(next.phase).toEqual({ name: 'kartu', since: 24000, endsAt: 64000, uncovered: true });
  const flash = after(next, tick(64000));
  expect(flash.phase).toMatchObject({ name: 'kilas', outcome: 'waktu-abis' });
  const answer = after(flash, tick(64800));
  expect(answer.phase).toEqual({ name: 'jawaban' });
  const passed = after(answer, lanjut(70000));
  expect(currentPlayer(passed)).toBe('Sari');
  expect(passed.turnLeftMs).toBe(60000);
  expect(passed.handover).toBe(false);
});
it('named: lewat with less than 5 s left ends the turn on the answer', () => {
  const kartu = inKartu([x, y, z], named);
  const answer = after(kartu, lewat('button', 58001), tick(58801));
  expect(answer.phase).toEqual({ name: 'jawaban' });
  expect(answer.current).toEqual(y);
  expect(answer.pile).toEqual(kartu.pile);
  const passed = after(answer, lanjut(70000));
  expect(passed.phase).toEqual({ name: 'siap', since: 70000 });
  expect(currentPlayer(passed)).toBe('Sari');
  expect(passed.turnLeftMs).toBe(60000);
});
it('named: lewat never ends the turn without a card timer', () => {
  const jeda = after(inKartu([x, y, z], { ...named, secondsPerCard: null }), lewat('button', 600000), tick(600800));
  expect(jeda.phase.name).toBe('jeda');
  const next = after(jeda, lanjut(601000));
  expect(currentPlayer(next)).toBe('Budi');
  expect(next.phase).toEqual({ name: 'kartu', since: 601000, endsAt: null, uncovered: true });
});
it('lists passed, timed-out, in-play and undealt cards as unguessed', () => {
  const pile = [a, b, card('c'), card('d')];
  const second = after(inKartu(pile, { ...base, jeda: false }), benar('tilt', 5000), tick(5800));
  const passed = after(second, lewat('tilt', 6000), tick(6800), udahan(7000));
  expect(passed.current?.key).toBe('c');
  expect(keys(unguessed(passed))).toEqual(['b', 'c', 'd']);
  // `b` is dealt at 5800 and times out at 65800; it is still `current`, but listed once.
  const timedOut = after(second, tick(65800), udahan(66000));
  expect(timedOut.current?.key).toBe('b');
  expect(keys(unguessed(timedOut))).toEqual(['b', 'c', 'd']);
});
it('does not modify the state it is given', () => {
  const siap = ready([a, b]);
  const kartu = inKartu([a, b], base, ON);
  const cases: [SessionState, SessionEvent][] = [
    [siap, sense(ON, 100)],
    [after(siap, lanjut(0)), tick(3000)],
    [kartu, lewat('tilt', 5000)],
    [kartu, hidden(5000)],
    [after(kartu, lewat('tilt', 5000)), tick(5800)],
    [inJawaban(), lanjut(9000)],
  ];
  for (const [state, event] of cases) {
    deepFreeze(state);
    expect(() => step(state, event)).not.toThrow();
    expect(step(state, event).state).not.toBe(state);
  }
});
