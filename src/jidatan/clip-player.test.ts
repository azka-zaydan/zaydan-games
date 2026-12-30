import { describe, expect, it } from 'vitest';
import { createClipPlayer, START_MS, type ClipVideo } from './clip-player';

const A = 'https://static.klipy.com/a.mp4';
const B = 'https://static.klipy.com/b.mp4';

const named = (name: string) => new DOMException('no', name);

interface Play {
  resolve: () => void;
  reject: (error: unknown) => void;
}

/** A video whose plays the test settles by hand, in the order they were asked for. */
function setup() {
  const calls: string[] = [];
  const plays: Play[] = [];
  let src: string | null = null;
  const video: ClipVideo & { paused: boolean } = {
    muted: false,
    paused: true,
    getAttribute: () => src,
    setAttribute(_, value) {
      src = value;
      calls.push(`src ${value}`);
    },
    removeAttribute() {
      src = null;
      calls.push('no src');
    },
    load: () => void calls.push('load'),
    play() {
      video.paused = false;
      calls.push('play');
      return new Promise<void>((resolve, reject) => plays.push({ resolve, reject }));
    },
    pause() {
      video.paused = true;
      calls.push('pause');
    },
  };
  const timers = new Set<() => void>();
  const player = createClipPlayer(video, (ms, run) => {
    expect(ms).toBe(START_MS);
    timers.add(run);
    return () => void timers.delete(run);
  });
  /** Lets the time of every start that is still counted run out. */
  const runOut = () => {
    for (const run of [...timers]) run();
  };
  return { video, calls, plays, timers, runOut, player };
}

describe('show', () => {
  it('plays the clip and says when it runs', async () => {
    const { player, calls, plays } = setup();
    const shown = player.show(A);
    expect(calls).toEqual([`src ${A}`, 'play']);
    plays[0].resolve();
    expect(await shown).toBe('playing');
    expect(player.refused).toBe(false);
  });

  it('is refused when the browser does not allow it, and remembers that', async () => {
    const { player, plays } = setup();
    const shown = player.show(A);
    plays[0].reject(named('NotAllowedError'));
    expect(await shown).toBe('refused');
    expect(player.refused).toBe(true);
    player.stop();
    expect(player.refused).toBe(true);
  });

  it.each([named('NotSupportedError'), new TypeError('no'), 'no'])('fails on %s', async (error) => {
    const { player, plays } = setup();
    const shown = player.show(A);
    plays[0].reject(error);
    expect(await shown).toBe('failed');
    expect(player.refused).toBe(false);
  });

  it('fails when play throws', async () => {
    const { video, player } = setup();
    video.play = () => {
      throw new TypeError('no');
    };
    expect(await player.show(A)).toBe('failed');
  });

  it('fails when the browser interrupts it while nothing took its place', async () => {
    const { player, plays, video } = setup();
    const shown = player.show(A);
    plays[0].reject(named('AbortError'));
    expect(await shown).toBe('failed');
    expect(player.refused).toBe(false);
    expect(video.getAttribute('src')).toBeNull();
  });

  it('fails when it does not run in time, and lets go of the clip', async () => {
    const { player, calls, plays, runOut } = setup();
    const shown = player.show(A);
    calls.length = 0;
    runOut();
    expect(await shown).toBe('failed');
    expect(calls).toEqual(['pause', 'no src', 'load']);
    plays[0].reject(named('NotAllowedError')); // too late to mean anything
    await Promise.resolve();
    expect(player.refused).toBe(false);
    expect(await player.resume()).toBe('replaced');
  });

  it.each<[string, (setting: ReturnType<typeof setup>) => void]>([
    ['runs', ({ plays }) => plays[0].resolve()],
    ['fails', ({ plays }) => plays[0].reject(named('NotSupportedError'))],
    ['is stopped', ({ player }) => player.stop()],
  ])('is no longer timed once it %s', async (_, end) => {
    const setting = setup();
    const shown = setting.player.show(A);
    end(setting);
    await shown;
    expect(setting.timers.size).toBe(0);
  });

  it('times a newer one on its own', () => {
    const { player, timers } = setup();
    void player.show(A);
    void player.show(B);
    expect(timers.size).toBe(1);
  });

  it.each<[string, (play: Play) => void]>([
    ['runs', (play) => play.resolve()],
    ['is refused', (play) => play.reject(named('NotAllowedError'))],
    ['fails', (play) => play.reject(named('NotSupportedError'))],
  ])('is replaced by a newer one, also when it %s later', async (_, settle) => {
    const { player, plays } = setup();
    const first = player.show(A);
    const second = player.show(B);
    settle(plays[0]);
    expect(await first).toBe('replaced');
    expect(player.refused).toBe(false);
    plays[1].resolve();
    expect(await second).toBe('playing');
  });
});

describe('stop', () => {
  it('lets go of a clip that has not started yet', async () => {
    const { player, calls, plays, video } = setup();
    const shown = player.show(A);
    calls.length = 0;
    player.stop();
    // Without waiting for the browser to settle the play.
    expect(await shown).toBe('replaced');
    expect(calls).toEqual(['pause', 'no src', 'load']);
    expect(video.getAttribute('src')).toBeNull();
    plays[0].reject(named('NotAllowedError'));
    await Promise.resolve();
    expect(player.refused).toBe(false);
  });
});

describe('unlock', () => {
  it('plays and pauses while nothing is shown, whatever comes of it', async () => {
    const { player, calls, plays, video } = setup();
    player.unlock();
    expect(video.muted).toBe(true);
    expect(calls).toEqual(['play', 'pause']);
    // Left unhandled, this would fail the run.
    plays[0].reject(named('AbortError'));
    await new Promise((resolve) => setImmediate(resolve));
    expect(player.refused).toBe(false);
  });

  it('leaves a clip alone, whether it runs or is about to', async () => {
    const { player, calls, plays } = setup();
    const shown = player.show(A);
    calls.length = 0;
    player.unlock();
    plays[0].resolve();
    expect(await shown).toBe('playing');
    player.unlock();
    expect(calls).toEqual([]);
  });

  it('works again once the clip has stopped', () => {
    const { player, calls } = setup();
    void player.show(A);
    player.stop();
    calls.length = 0;
    player.unlock();
    expect(calls).toEqual(['play', 'pause']);
  });

  it('does not forget a refusal', async () => {
    const { player, plays } = setup();
    const shown = player.show(A);
    plays[0].reject(named('NotAllowedError'));
    await shown;
    player.unlock();
    expect(player.refused).toBe(true);
  });

  it('does not throw when play does', () => {
    const { video, player } = setup();
    video.play = () => {
      throw new Error('no');
    };
    expect(() => player.unlock()).not.toThrow();
  });
});

describe('startOver', () => {
  it('forgets a refusal, and unlocks', async () => {
    const { player, calls, plays } = setup();
    const shown = player.show(A);
    plays[0].reject(named('NotAllowedError'));
    await shown;
    calls.length = 0;
    player.startOver();
    expect(player.refused).toBe(false);
    expect(calls).toEqual(['play', 'pause']);
  });

  it('can be refused again', async () => {
    const { player, plays } = setup();
    player.startOver();
    const shown = player.show(A);
    plays[1].reject(named('NotAllowedError'));
    expect(await shown).toBe('refused');
    expect(player.refused).toBe(true);
  });
});

describe('resume', () => {
  it('does nothing without a clip to run', async () => {
    const { player, calls, plays } = setup();
    expect(await player.resume()).toBe('replaced');
    expect(calls).toEqual([]);

    void player.show(A);
    player.stop();
    const failed = player.show(B);
    plays[1].reject(named('NotSupportedError'));
    await failed;
    calls.length = 0;
    expect(await player.resume()).toBe('replaced');
    expect(calls).toEqual([]);
  });

  it('starts the clip again', async () => {
    const { player, calls, plays } = setup();
    const shown = player.show(A);
    plays[0].resolve();
    await shown;
    calls.length = 0;
    const resumed = player.resume();
    expect(calls).toEqual(['pause', 'play']);
    plays[1].resolve();
    expect(await resumed).toBe('playing');
  });

  it('takes over from a clip that has not started yet', async () => {
    const { player, plays } = setup();
    const shown = player.show(A);
    const resumed = player.resume();
    plays[0].reject(named('AbortError'));
    plays[1].resolve();
    expect(await shown).toBe('replaced');
    expect(await resumed).toBe('playing');
  });

  it('says why the clip does not run again', async () => {
    const { player, plays } = setup();
    const shown = player.show(A);
    plays[0].resolve();
    await shown;
    const resumed = player.resume();
    plays[1].reject(named('NotAllowedError'));
    expect(await resumed).toBe('refused');
    expect(player.refused).toBe(true);
  });
});
