import { describe, expect, it } from 'vitest';
import { createSession, currentPlayer, step, type SessionConfig, type SessionEvent, type SessionState } from '../session/machine';
import type { CardMedia, GifProvider } from '../deck/types';
import { card, deepFreeze } from '../test-support';
import {
  answerHint,
  answerLine,
  countdown,
  coverStuck,
  nextPlayer,
  SENSOR_WAIT_MS,
  sensorNote,
  shownMedia,
  shownProviders,
  timerFraction,
  unseenCount,
} from './view';

const base: SessionConfig = { secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: false, players: [] };
const pile = [card('a'), card('b'), card('c')];

const lanjut = (now: number): SessionEvent => ({ type: 'lanjut', now });
const tick = (now: number): SessionEvent => ({ type: 'tick', now });
const udahan = (now: number): SessionEvent => ({ type: 'udahan', now });

const run = (state: SessionState, ...events: SessionEvent[]) =>
  events.reduce((current, event) => step(current, event).state, state);

const siap = (config: SessionConfig = base) => createSession(pile, config, 0);
const hitung = () => run(siap(), lanjut(1000));
const kartu = (config: SessionConfig = base) => run(siap(config), lanjut(1000), tick(4000));

describe('countdown', () => {
  it.each([
    [1000, 3],
    [2001, 2],
    [3999, 1],
    [4000, 1],
  ])('at %i shows %i', (now, seconds) => {
    expect(countdown(hitung(), now)).toBe(seconds);
  });

  it('never goes over the length of the countdown', () => {
    expect(countdown(hitung(), 0)).toBe(3);
  });

  it('is null outside the countdown', () => {
    expect(countdown(siap(), 1000)).toBeNull();
    expect(countdown(kartu(), 4000)).toBeNull();
  });
});

describe('timerFraction', () => {
  it.each([
    [4000, 1],
    [34_000, 0.5],
    [64_000, 0],
    [70_000, 0],
    [0, 1],
  ])('at %i is %d', (now, fraction) => {
    expect(timerFraction(kartu(), now)).toBe(fraction);
  });

  it('is the share of the turn when the card has no timer of its own', () => {
    expect(timerFraction(kartu({ ...base, secondsPerCard: null, turnSeconds: 60 }), 34_000)).toBe(0.5);
  });

  it('starts full on a fresh card when the turn is shorter than the card', () => {
    const fresh = kartu({ ...base, secondsPerCard: 120, turnSeconds: 60 });
    expect(timerFraction(fresh, 4000)).toBe(1);
    expect(timerFraction(fresh, 34_000)).toBe(0.5);
  });

  it('starts partly filled on a later card of the same turn', () => {
    const second = run(
      kartu({ ...base, secondsPerCard: 120, turnSeconds: 60, jeda: false }),
      { type: 'benar', now: 19_000, source: 'button' },
      tick(20_000),
    );
    expect(timerFraction(second, 20_000)).toBe(0.75);
  });

  it('is null without a timer', () => {
    expect(timerFraction(kartu({ ...base, secondsPerCard: null }), 4000)).toBeNull();
  });

  it('is null while no card is showing', () => {
    expect(timerFraction(siap(), 0)).toBeNull();
    expect(timerFraction(hitung(), 2000)).toBeNull();
  });
});

describe('coverStuck', () => {
  const upright = { sensor: true, upright: true, nearNeutral: false, nearBase: false };
  const near = { ...upright, nearNeutral: true, nearBase: true };
  const sense = (now: number, value: typeof upright): SessionEvent => ({ type: 'sense', now, sense: value });
  // Answered at 5000 on the forehead and tilted from then on: the cover is up from 5800.
  const cover = (source: 'tilt' | 'button') =>
    run(kartu(), sense(4500, near), { type: 'benar', now: 5000, source }, sense(5100, upright), tick(5800));

  it.each(['tilt', 'button'] as const)('starts once the phone has been upright for 3 s, after a %s', (source) => {
    expect(cover(source).phase).toMatchObject({ name: 'jeda', uprightSince: 5800 });
    expect(coverStuck(cover(source), 8799)).toBe(false);
    expect(coverStuck(cover(source), 8800)).toBe(true);
  });

  it('is over while the phone is not upright', () => {
    expect(coverStuck(run(cover('tilt'), sense(9000, { ...upright, upright: false })), 20_000)).toBe(false);
  });

  it('is never so on a cover that ends by time, or without a cover', () => {
    const timed = run(kartu(), { type: 'benar', now: 5000, source: 'button' }, tick(5800));
    expect(timed.phase).toMatchObject({ name: 'jeda', wait: 'time' });
    for (const state of [timed, siap(), hitung(), kartu()]) expect(coverStuck(state, 20_000)).toBe(false);
  });
});

describe('unseenCount', () => {
  it('counts the whole pile before anything is dealt', () => {
    expect(unseenCount(siap())).toBe(3);
  });

  it('leaves out the card that was on the screen when the session ended', () => {
    const ended = run(kartu(), udahan(5000));
    expect(ended.phase.name).toBe('rekap');
    expect(unseenCount(ended)).toBe(2);
  });

  it('leaves out a card that was put away and never came back', () => {
    const away = run(kartu(), { type: 'hidden', now: 5000 }, udahan(6000));
    expect(away.phase.name).toBe('rekap');
    expect(unseenCount(away)).toBe(2);
  });

  it('leaves out the ones that got a result, whichever it was', () => {
    const third = run(
      kartu(),
      { type: 'benar', now: 5000, source: 'button' },
      tick(6000),
      lanjut(7000),
      lanjut(8000),
      tick(11_000),
      { type: 'lewat', now: 12_000, source: 'button' },
      tick(13_000),
      tick(16_000),
    );
    expect(third.phase.name).toBe('kartu');
    expect(third.results.map((result) => result.outcome)).toEqual(['benar', 'lewat']);
    expect(unseenCount(run(third, { type: 'udahan', now: 17_000 }))).toBe(0);
  });

  it('is zero when every card got a result', () => {
    const done = [13_000, 21_000, 29_000].reduce(
      (state, end) =>
        run(
          state,
          lanjut(end - 7000),
          tick(end - 4000),
          { type: 'benar', now: end - 3000, source: 'key' },
          tick(end),
          lanjut(end),
        ),
      siap(),
    );
    expect(done.phase.name).toBe('rekap');
    expect(done.results).toHaveLength(3);
    expect(unseenCount(done)).toBe(0);
  });
});

const photo = (mediaId: string): CardMedia => ({ kind: 'photo', mediaId });
const preset = (file: string): CardMedia => ({ kind: 'preset', file });
// Every card but the last is answered, and the last one is left in play.
const playedToLast = (...media: (CardMedia | undefined)[]) => {
  const cards = media.map((one, i) => ({ ...card(`${i}`), ...(one && { media: one }) }));
  let state = run(createSession(cards, { ...base, secondsPerCard: null }, 0), lanjut(1000), tick(4000));
  for (let at = 5000; state.pile.length > 0; at += 10_000) {
    state = run(state, { type: 'benar', now: at, source: 'button' }, tick(at + 800), tick(at + 3800));
  }
  expect(state.phase.name).toBe('kartu');
  return deepFreeze(state);
};

describe('shownMedia', () => {
  it('is empty before a card came up', () => {
    expect(shownMedia(siap())).toEqual([]);
  });

  it('lists the media of the cards that have some, in the order they came up', () => {
    const state = playedToLast(photo('b'), undefined, preset('x/y.webp'), photo('a'), undefined);
    expect(shownMedia(state)).toEqual([photo('b'), preset('x/y.webp'), photo('a')]);
  });

  it('lists the same picture once', () => {
    const gif = (id: string): CardMedia => ({ kind: 'gif', provider: 'giphy', id });
    const state = playedToLast(
      photo('a'), preset('x/y.webp'), gif('a'), photo('a'), preset('x/y.webp'), gif('a'), gif('b'), undefined,
    );
    expect(shownMedia(state)).toEqual([photo('a'), preset('x/y.webp'), gif('a'), gif('b')]);
  });

  it('leaves out the card in play until it has a result or the session is over', () => {
    const state = playedToLast(photo('a'), photo('b'));
    expect(shownMedia(state)).toEqual([photo('a')]);
    const answered = run(state, { type: 'lewat', now: 50_000, source: 'button' });
    expect(shownMedia(answered)).toEqual([photo('a'), photo('b')]);
    expect(shownMedia(run(state, udahan(50_000)))).toEqual([photo('a'), photo('b')]);
  });

  it('lists a card that was put away and never came back once the session is over', () => {
    const away = run(playedToLast(photo('a'), photo('b')), { type: 'hidden', now: 50_000 });
    expect(away.phase.name).toBe('siap');
    expect(shownMedia(away)).toEqual([photo('a')]);
    expect(shownMedia(run(away, udahan(51_000)))).toEqual([photo('a'), photo('b')]);
  });

  it('leaves out a card that never showed when the session is over', () => {
    const cards = [{ ...card('0'), media: photo('a') }, { ...card('1'), media: photo('b') }];
    const ready = createSession(cards, base, 0);
    expect(shownMedia(run(ready, udahan(500)))).toEqual([]);
    expect(shownMedia(run(ready, lanjut(1000), udahan(2000)))).toEqual([]);
    const covered = run(ready, lanjut(1000), tick(4000), { type: 'benar', now: 5000, source: 'button' }, tick(5800));
    expect(covered.phase.name).toBe('jeda');
    expect(shownMedia(run(covered, udahan(6000)))).toEqual([photo('a')]);
  });

  it('lists a card once that was answered just before the session ended', () => {
    const flash = run(playedToLast(photo('a')), { type: 'benar', now: 50_000, source: 'button' }, udahan(50_100));
    expect(flash.phase.name).toBe('rekap');
    expect(shownMedia(flash)).toEqual([photo('a')]);
  });
});

describe('shownProviders', () => {
  const gif = (provider: GifProvider, id: string): CardMedia => ({ kind: 'gif', provider, id });

  it('is empty when no GIF came up', () => {
    expect(shownProviders(siap())).toEqual([]);
    expect(shownProviders(playedToLast(photo('a'), undefined, gif('klipy', '1')))).toEqual([]);
  });

  it('names a provider once', () => {
    const state = playedToLast(gif('giphy', 'a'), photo('a'), gif('giphy', 'b'), undefined);
    expect(shownProviders(state)).toEqual(['giphy']);
  });

  it('names both in their own order, whichever came up first', () => {
    const state = playedToLast(gif('giphy', 'a'), gif('klipy', '1'), undefined);
    expect(shownProviders(state)).toEqual(['klipy', 'giphy']);
  });

  it('counts the card that was on screen when the session ended', () => {
    const state = playedToLast(undefined, gif('klipy', '1'));
    expect(shownProviders(state)).toEqual([]);
    expect(shownProviders(run(state, udahan(50_000)))).toEqual(['klipy']);
  });
});

describe('sensorNote', () => {
  it('says denied right away', () => {
    expect(sensorNote('denied', false, 0)).toBe('denied');
  });

  it('waits for the sensor before calling it silent', () => {
    expect(sensorNote('granted', false, SENSOR_WAIT_MS)).toBeNull();
    expect(sensorNote('granted', false, SENSOR_WAIT_MS + 1)).toBe('silent');
    expect(sensorNote('unsupported', false, 1501)).toBe('silent');
  });

  it('says nothing about a live sensor', () => {
    expect(sensorNote('granted', true, 5000)).toBeNull();
  });
});

describe('answerHint', () => {
  const input: Parameters<typeof answerHint>[0] = {
    access: 'granted',
    sensorLive: false,
    sinceStartMs: 1501,
    tiltOff: false,
    tiltMeans: 'nunduk-benar',
    finePointer: false,
  };

  it('names the buttons or keys right away when access is denied', () => {
    const denied = { ...input, access: 'denied', sinceStartMs: 0 } as const;
    expect(answerHint(denied)).toBe('buttons');
    expect(answerHint({ ...denied, finePointer: true })).toBe('keys');
  });

  it('says nothing while waiting for the sensor', () => {
    expect(answerHint({ ...input, sinceStartMs: 1500 })).toBeNull();
    expect(answerHint({ ...input, access: 'unsupported', sinceStartMs: 1500 })).toBeNull();
  });

  it('falls back to the buttons when the sensor stays silent', () => {
    expect(answerHint(input)).toBe('buttons');
    expect(answerHint({ ...input, access: 'unsupported' })).toBe('buttons');
  });

  it('names the tilt that means benar with a live sensor', () => {
    const live = { ...input, sensorLive: true, sinceStartMs: 0 };
    expect(answerHint(live)).toBe('nunduk');
    expect(answerHint({ ...live, tiltMeans: 'dongak-benar' })).toBe('dongak');
  });

  it('ignores a live sensor when tilt is off', () => {
    const off = { ...input, sensorLive: true, tiltOff: true };
    expect(answerHint({ ...off, finePointer: true })).toBe('keys');
    expect(answerHint(off)).toBe('buttons');
  });
});

describe('answerLine', () => {
  it.each([
    [true, false, 'play.jawaban.tap'],
    [false, false, 'play.jawaban.tap.last'],
    [true, true, 'play.jawaban.click'],
    [false, true, 'play.jawaban.click.last'],
  ])('with more cards %s and only a mouse %s is %s', (hasMore, mouseOnly, key) => {
    expect(answerLine(hasMore, mouseOnly)).toBe(key);
  });

  it.each([
    [true, 'Budi', false, 'play.jawaban.tap.named'],
    [true, 'Budi', true, 'play.jawaban.click.named'],
    [false, null, false, 'play.jawaban.tap.last'],
    [false, null, true, 'play.jawaban.click.last'],
  ])('with more cards %s, next player %s and only a mouse %s is %s', (hasMore, next, mouseOnly, key) => {
    expect(answerLine(hasMore, mouseOnly, next)).toBe(key);
  });
});

describe('nextPlayer', () => {
  const named = (...players: string[]): SessionConfig => ({ ...base, players });
  // From the card that was answered to the next one.
  const passOn = (state: SessionState, at: number) =>
    run(
      state,
      { type: 'benar', now: at, source: 'button' },
      tick(at + 800),
      lanjut(at + 900),
      lanjut(at + 1300),
      tick(at + 4300),
    );

  it('is the second player on the first card', () => {
    expect(nextPlayer(kartu(named('Budi', 'Sari')))).toBe('Sari');
  });

  it('wraps to the first player after the last', () => {
    expect(nextPlayer(passOn(kartu(named('Budi', 'Sari')), 5000))).toBe('Budi');
  });

  it('stays the same while the answered card is shown', () => {
    const answer = run(kartu(named('Budi', 'Sari')), { type: 'benar', now: 5000, source: 'button' }, tick(5800));
    expect(answer.phase.name).toBe('jawaban');
    expect(nextPlayer(answer)).toBe('Sari');
  });

  it('is who has the turn once the answer screen is left', () => {
    const cards = [card('a'), card('b', ['Sari']), card('c', ['Sari'])];
    let state = createSession(cards, named('Budi', 'Sari', 'Tono'), 0);
    const turns: (string | null)[] = [];
    for (let at = 1000; state.phase.name !== 'rekap'; at += 10_000) {
      state = run(state, lanjut(at), tick(at + 3000), { type: 'benar', now: at + 4000, source: 'button' }, tick(at + 4800));
      expect(state.phase.name).toBe('jawaban');
      const next = nextPlayer(state);
      state = run(state, lanjut(at + 5000));
      if (next === null) expect(state.phase.name).toBe('rekap');
      else expect(currentPlayer(state)).toBe(next);
      turns.push(next);
    }
    expect(turns).toEqual(['Tono', 'Budi', null]); // never Sari, who wrote what is left
  });

  it('skips a player who wrote every card that is left', () => {
    const cards = [card('a'), card('b', ['Sari']), card('c', ['Sari'])];
    const session = createSession(cards, named('Budi', 'Sari', 'Tono'), 0);
    expect(nextPlayer(run(session, lanjut(1000), tick(4000)))).toBe('Tono');
  });

  it('is null without players', () => {
    expect(nextPlayer(kartu())).toBeNull();
  });

  it('is null on the last card', () => {
    const last = passOn(passOn(kartu(named('Budi', 'Sari')), 5000), 10_000);
    expect(last.phase.name).toBe('kartu');
    expect(last.pile).toEqual([]);
    expect(nextPlayer(last)).toBeNull();
  });
});
