import { describe, expect, it, vi } from 'vitest';
import type { Deck } from '../core/deck/types';
import { timerFraction, type SensorAccess } from '../core/play/view';
import { TAP_DEAF_MS, currentPlayer } from '../core/session/machine';
import { DEFAULT_SETTINGS, type Settings } from '../core/settings';
import { landscapeAngles, ramp } from '../core/tilt/test-support';
import type { RawSample } from '../device/sensors';
import { createRuntime, type Devices, type Snapshot } from './runtime';

const deck = (...texts: string[]): Deck => ({
  id: 'd',
  name: 'd',
  style: 'jelasin',
  createdAt: 0,
  updatedAt: 0,
  cards: texts.map((text) => ({ id: text, text })),
});

const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over });

const TAP_CALLS = ['sensors.request', 'sound.unlock', 'wakeLock.hold', 'landscape.enter'];

function fakeDevices(request: () => Promise<SensorAccess> = () => Promise.resolve('denied')) {
  const calls: string[] = [];
  const frames = new Set<(now: number) => void>();
  const watchers = new Set<(visible: boolean) => void>();
  const listeners = new Set<(sample: RawSample) => void>();
  let clock = 0;
  let seed = 0;

  function subscribe<T>(name: string, set: Set<T>, run: T): () => void {
    calls.push(name);
    set.add(run);
    return () => {
      calls.push(`${name}.stop`);
      set.delete(run);
    };
  }

  const devices: Devices = {
    now: () => clock,
    seed: () => ++seed,
    everyFrame: (run) => subscribe('everyFrame', frames, run),
    onVisibility: (run) => subscribe('onVisibility', watchers, run),
    sensors: {
      defaultSign: 1,
      request() {
        calls.push('sensors.request');
        return request();
      },
      listen: (emit) => subscribe('sensors.listen', listeners, emit),
    },
    sound: {
      unlock: () => void calls.push('sound.unlock'),
      play: (name) => void calls.push(`sound.play:${name}`),
    },
    vibrate: (name) => void calls.push(`vibrate:${name}`),
    wakeLock: {
      hold: () => void calls.push('wakeLock.hold'),
      release: () => void calls.push('wakeLock.release'),
    },
    landscape: {
      enter: () => void calls.push('landscape.enter'),
      leave: () => void calls.push('landscape.leave'),
    },
  };

  return {
    devices,
    calls,
    count: (name: string) => calls.filter((call) => call === name).length,
    now: () => clock,
    frame(at: number) {
      clock = at;
      for (const run of [...frames]) run(at);
    },
    tilt(at: number, degrees: number) {
      clock = at;
      for (const emit of [...listeners]) emit({ kind: 'orientation', ...landscapeAngles(degrees) });
    },
    show(visible: boolean, at = clock) {
      clock = at;
      for (const run of [...watchers]) run(visible);
    },
  };
}

function setUp(request?: () => Promise<SensorAccess>) {
  const fake = fakeDevices(request);
  const onChange = vi.fn<(snapshot: Snapshot) => void>();
  const runtime = createRuntime(fake.devices, onChange);

  const session = () => {
    const { play } = runtime.snapshot();
    if (play === null) throw new Error('no session');
    return play.session;
  };
  const phase = () => session().phase.name;
  const run = (ms: number, stepMs = 100) => {
    const end = fake.now() + ms;
    while (fake.now() < end) fake.frame(Math.min(end, fake.now() + stepMs));
  };
  // From `siap` to the card, by hand.
  const toCard = () => {
    run(TAP_DEAF_MS);
    runtime.act('lanjut', 'button');
    run(3000);
    expect(phase()).toBe('kartu');
  };
  // Everything dealt and not yet dealt, in no particular order.
  const pileKeys = () => session().pile.map((card) => card.key).sort();

  return { ...fake, runtime, onChange, session, phase, run, toCard, pileKeys };
}

const granted = () => Promise.resolve<SensorAccess>('granted');

describe('start', () => {
  it('does everything a tap must do before it waits', async () => {
    const full = setUp();
    const started = full.runtime.start([deck('a')], settings(), []);
    expect(full.calls).toEqual(TAP_CALLS);
    await started;

    const windowed = setUp();
    const startedToo = windowed.runtime.start([deck('a')], settings({ fullscreen: false }), []);
    expect(windowed.calls).toEqual(TAP_CALLS.slice(0, 3));
    await startedToo;

    const muted = setUp();
    const startedMuted = muted.runtime.start([deck('a')], settings({ sound: false }), []);
    expect(muted.calls).toEqual(TAP_CALLS.filter((call) => call !== 'sound.unlock'));
    await startedMuted;
  });

  it('does nothing without cards', async () => {
    const { runtime, calls, onChange } = setUp();
    expect(await runtime.start([], settings(), [])).toBe(false);
    expect(calls).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
    expect(runtime.snapshot()).toEqual({ play: null, access: 'granted', startedAt: 0, now: 0 });
  });

  it('starts in siap and reports each frame', async () => {
    const { runtime, onChange, frame, phase } = setUp();
    expect(await runtime.start([deck('a')], settings(), [])).toBe(true);
    expect(phase()).toBe('siap');
    expect(onChange).toHaveBeenCalledTimes(1);
    frame(16);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ now: 16 }));
  });

  it('counts a failing permission request as denied', async () => {
    const { runtime, count } = setUp(() => Promise.reject(new Error('no')));
    expect(await runtime.start([deck('a')], settings(), [])).toBe(true);
    expect(runtime.snapshot().access).toBe('denied');
    expect(count('sensors.listen')).toBe(0);
  });

  it('replaces a start that is still waiting', async () => {
    const answers: ((access: SensorAccess) => void)[] = [];
    const { runtime, count, pileKeys } = setUp(() => new Promise((resolve) => answers.push(resolve)));
    const first = runtime.start([deck('a')], settings(), []);
    const second = runtime.start([deck('b')], settings(), []);
    for (const answer of answers) answer('granted');
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(count('sensors.listen')).toBe(1);
    expect(count('everyFrame')).toBe(1);
    expect(pileKeys()).toEqual(['d:b']);
  });

  it('ends the session that is running', async () => {
    const { runtime, count, pileKeys } = setUp(granted);
    await runtime.start([deck('a')], settings(), []);
    await runtime.start([deck('b')], settings(), []);
    for (const name of ['sensors.listen', 'everyFrame', 'onVisibility']) {
      expect(count(name)).toBe(2);
      expect(count(`${name}.stop`)).toBe(1);
    }
    expect(count('wakeLock.release')).toBe(1);
    expect(pileKeys()).toEqual(['d:b']);
  });
});

describe('a round', () => {
  it('can be played without sensors', async () => {
    const { runtime, count, phase, toCard } = setUp();
    await runtime.start([deck('a', 'b')], settings(), []);
    expect(count('sensors.listen')).toBe(0);
    toCard();
    runtime.act('benar', 'button');
    expect(phase()).toBe('kilas');
    expect(count('sound.play:benar')).toBe(1);
    expect(count('vibrate:benar')).toBe(1);
  });

  it('says that a key gave the answer', async () => {
    const { runtime, session, toCard } = setUp();
    await runtime.start([deck('a', 'b')], settings(), []);
    toCard();
    runtime.act('benar', 'key');
    expect(session().phase).toMatchObject({ name: 'kilas', outcome: 'benar', via: 'key' });
  });

  it('unlocks the sound on every press, unless sound is off', async () => {
    const loud = setUp();
    await loud.runtime.start([deck('a', 'b')], settings(), []);
    expect(loud.count('sound.unlock')).toBe(1);
    loud.run(TAP_DEAF_MS);
    loud.runtime.act('lanjut', 'button');
    expect(loud.count('sound.unlock')).toBe(2);

    const muted = setUp();
    await muted.runtime.start([deck('a', 'b')], settings({ sound: false }), []);
    muted.run(TAP_DEAF_MS);
    muted.runtime.act('lanjut', 'button');
    expect(muted.phase()).toBe('hitung');
    expect(muted.count('sound.unlock')).toBe(0);
  });

  it('scores the card on a nod', async () => {
    const { runtime, tilt, frame, now, count, phase, session } = setUp(granted);
    await runtime.start([deck('a', 'b')], settings(), []);
    const step = (at: number, degrees: number) => {
      tilt(at, degrees);
      frame(at);
    };
    while (phase() !== 'kartu' && now() < 10_000) step(now() + 16, 10);
    expect(phase()).toBe('kartu');
    const shown = now();
    while (now() < shown + 500) step(now() + 16, 10);
    const from = now();
    const nod = [
      { t: from, tilt: 10 },
      { t: from + 200, tilt: -60 },
      { t: from + 500, tilt: -60 },
    ];
    for (const { t, tilt: degrees } of ramp(nod, 62.5)) step(t, degrees);
    expect(count('sound.play:benar')).toBe(1);
    expect(session().phase).toMatchObject({ name: 'kilas', outcome: 'benar', via: 'tilt' });
  });

  it('says when a card comes up', async () => {
    const { runtime, count, toCard, run } = setUp();
    await runtime.start([deck('a', 'b')], settings(), []);
    expect(count('sound.play:kartu')).toBe(0);
    toCard();
    run(500);
    expect(count('sound.play:kartu')).toBe(1);
  });

  it('stays quiet when sound and vibration are off', async () => {
    const { runtime, calls, phase, toCard, run } = setUp();
    await runtime.start([deck('a', 'b')], settings({ sound: false, vibrate: false, secondsPerCard: 30 }), []);
    toCard();
    run(30_000);
    expect(phase()).toBe('kilas');
    expect(calls.filter((call) => /^(sound\.play|vibrate):/.test(call))).toEqual([]);
  });

  it('does not notify on samples', async () => {
    const { runtime, onChange, tilt } = setUp(granted);
    await runtime.start([deck('a')], settings(), []);
    onChange.mockClear();
    for (let i = 1; i <= 50; i++) tilt(i * 16, 10);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('a page that stops running', () => {
  it('puts the card away when it is hidden', async () => {
    const { runtime, show, count, phase, toCard } = setUp();
    await runtime.start([deck('a', 'b')], settings(), []);
    toCard();
    show(false);
    expect(phase()).toBe('siap');
    expect(count('wakeLock.hold')).toBe(1);
    show(true);
    expect(count('wakeLock.hold')).toBe(2);
  });

  it('treats a long silence as a hidden page', async () => {
    const { runtime, frame, now, phase, session, toCard, run } = setUp();
    await runtime.start([deck('a', 'b')], settings({ secondsPerCard: 60 }), []);
    toCard();
    run(10_000);
    frame(now() + 30_000);
    expect(phase()).toBe('siap');
    toCard();
    expect(timerFraction(session(), now())).toBeCloseTo(50 / 60, 2);
  });

  it('keeps the time of the card when the page is told late that it was hidden', async () => {
    const { runtime, show, now, session, toCard, run } = setUp();
    await runtime.start([deck('a', 'b')], settings({ secondsPerCard: 60 }), []);
    toCard();
    run(10_000);
    show(false, now() + 30_000);
    show(true);
    toCard();
    expect(timerFraction(session(), now())).toBeCloseTo(50 / 60, 2);
  });

  it('reports the recap when a sample is what ends the silence', async () => {
    const { runtime, tilt, now, phase, count, onChange, toCard } = setUp(granted);
    await runtime.start([deck('a')], settings(), []);
    toCard();
    runtime.act('lewat', 'button');
    onChange.mockClear();
    tilt(now() + 5000, 10);
    expect(phase()).toBe('rekap');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(count('everyFrame.stop')).toBe(1);
  });
});

describe('the end of a session', () => {
  it('lets go of everything at the recap', async () => {
    const { runtime, count, frame, now, phase, onChange, toCard } = setUp(granted);
    await runtime.start([deck('a', 'b')], settings(), []);
    toCard();
    runtime.act('udahan', 'button');
    expect(phase()).toBe('rekap');
    for (const name of ['sensors.listen.stop', 'everyFrame.stop', 'onVisibility.stop']) expect(count(name)).toBe(1);
    expect(count('wakeLock.release')).toBe(1);
    expect(count('landscape.leave')).toBe(1);

    const recap = runtime.snapshot();
    onChange.mockClear();
    frame(now() + 100);
    expect(onChange).not.toHaveBeenCalled();
    expect(runtime.snapshot()).toBe(recap);
  });

  it('drops the session on close', async () => {
    const { runtime, calls, count, frame, now, onChange, toCard } = setUp(granted);
    await runtime.start([deck('a', 'b')], settings(), []);
    toCard();
    onChange.mockClear();
    runtime.close();
    expect(runtime.snapshot().play).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    for (const name of ['sensors.listen.stop', 'everyFrame.stop', 'onVisibility.stop']) expect(count(name)).toBe(1);
    expect(count('wakeLock.release')).toBe(1);
    expect(count('landscape.leave')).toBe(1);

    const logged = calls.length;
    frame(now() + 100);
    runtime.close();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(logged);
  });

  it('gives back what a waiting start took when it is closed', async () => {
    let answer: (access: SensorAccess) => void = () => {};
    const { runtime, count } = setUp(() => new Promise((resolve) => (answer = resolve)));
    const started = runtime.start([deck('a')], settings(), []);
    runtime.close();
    expect(count('wakeLock.release')).toBe(1);
    expect(count('landscape.leave')).toBe(1);
    answer('granted');
    expect(await started).toBe(false);
    expect(count('sensors.listen')).toBe(0);
    expect(count('everyFrame')).toBe(0);
    expect(runtime.snapshot().play).toBeNull();
  });
});

describe('again', () => {
  it('deals the same cards again', async () => {
    const { runtime, calls, phase, pileKeys, toCard } = setUp();
    await runtime.start([deck('a', 'b', 'c')], settings(), []);
    const dealt = pileKeys();
    toCard();
    runtime.act('udahan', 'button');
    const logged = calls.length;
    const restarted = runtime.again('all');
    expect(calls.slice(logged)).toEqual(TAP_CALLS);
    expect(await restarted).toBe(true);
    expect(phase()).toBe('siap');
    expect(pileKeys()).toEqual(dealt);
  });

  it('keeps the settings of the session before it', async () => {
    const { runtime, count, session, run } = setUp();
    await runtime.start([deck('a', 'b')], settings({ fullscreen: false, secondsPerCard: 30 }), []);
    run(TAP_DEAF_MS);
    runtime.act('udahan', 'button');
    expect(await runtime.again('all')).toBe(true);
    expect(count('landscape.enter')).toBe(0);
    expect(session().config.secondsPerCard).toBe(30);
  });

  it('deals only the cards nobody guessed', async () => {
    const { runtime, session, phase, pileKeys, run, toCard } = setUp();
    await runtime.start([deck('a', 'b', 'c')], settings({ jawaban: true }), []);
    const dealt = pileKeys();
    toCard();
    const guessed = session().current?.key;
    runtime.act('benar', 'button');
    run(800);
    expect(phase()).toBe('jawaban');
    runtime.act('lanjut', 'button');
    toCard();
    runtime.act('lewat', 'button');
    runtime.act('udahan', 'button');
    expect(await runtime.again('unguessed')).toBe(true);
    expect(pileKeys()).toEqual(dealt.filter((key) => key !== guessed));
    expect(pileKeys()).toHaveLength(2);
  });

  it('refuses when all were guessed', async () => {
    const { runtime, calls, phase, run, toCard } = setUp();
    await runtime.start([deck('a')], settings({ jawaban: true }), []);
    toCard();
    runtime.act('benar', 'button');
    run(800);
    runtime.act('lanjut', 'button');
    expect(phase()).toBe('rekap');
    const recap = runtime.snapshot();
    const logged = calls.length;
    expect(await runtime.again('unguessed')).toBe(false);
    expect(runtime.snapshot()).toBe(recap);
    expect(calls).toHaveLength(logged);
  });
});

describe('named players', () => {
  const players = ['Budi', 'Sari'];

  it('takes turns in the order given, the first one first', async () => {
    const { runtime, session } = setUp();
    await runtime.start([deck('a', 'b')], settings({ named: true }), players);
    expect(session().config.players).toEqual(players);
    expect(currentPlayer(session())).toBe('Budi');
  });

  it('is not touched by a later change to the list it was given', async () => {
    const { runtime, session, run } = setUp();
    const given = [...players];
    await runtime.start([deck('a', 'b')], settings({ named: true }), given);
    given.reverse();
    given.push('Tono');
    expect(session().config.players).toEqual(players);
    run(TAP_DEAF_MS);
    runtime.act('udahan', 'button');
    expect(await runtime.again('all')).toBe(true);
    expect(session().config.players).toEqual(players);
  });

  it('leaves the players out when names are off', async () => {
    const { runtime, session } = setUp();
    await runtime.start([deck('a', 'b')], settings({ named: false }), players);
    expect(session().config.players).toEqual([]);
    expect(currentPlayer(session())).toBeNull();
  });

  it.each(['all', 'unguessed'] as const)('keeps the players when playing %s again', async (which) => {
    const { runtime, session, run } = setUp();
    await runtime.start([deck('a', 'b')], settings({ named: true }), players);
    run(TAP_DEAF_MS);
    runtime.act('udahan', 'button');
    expect(await runtime.again(which)).toBe(true);
    expect(session().config.players).toEqual(players);
    expect(currentPlayer(session())).toBe('Budi');
  });
});
