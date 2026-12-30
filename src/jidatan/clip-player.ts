// Plays the clips of GIF cards, one after another in one video element. A phone lets a video start by itself only
// after it was played inside a tap once, and that holds for the element, not for the page.

export const START_MS = 3000; // how long a clip has to start before it counts as failed

/** Runs `run` once after `ms`, unless the returned function is called before. */
export type After = (ms: number, run: () => void) => () => void;

/**
 * What came of a play: 'refused' when the browser does not let the video start without a tap, 'failed' when this clip
 * cannot be played or does not start in time, 'replaced' when something else took its place first.
 */
export type ClipOutcome = 'playing' | 'refused' | 'failed' | 'replaced';

/** The part of a <video> the player uses, so that a test can stand in for it. */
export interface ClipVideo {
  muted: boolean;
  readonly paused: boolean;
  getAttribute(name: 'src'): string | null;
  setAttribute(name: 'src', value: string): void;
  removeAttribute(name: 'src'): void;
  load(): void;
  play(): Promise<void>;
  pause(): void;
}

export interface ClipPlayer {
  /** Call inside a tap: lets later plays start without one. Never throws. */
  unlock(): void;
  /** `unlock` for the tap that starts a round: also forgets a refusal, so that the round tries its clips again. */
  startOver(): void;
  /** Plays `url` from its start. Resolves once it runs, or with why it does not. A newer call or `stop` makes an older one resolve 'replaced'. */
  show(url: string): Promise<ClipOutcome>;
  /** Stops and lets go of the clip. */
  stop(): void;
  /**
   * For when the page is seen again: starts the clip that should be running, and takes over from the call that
   * started it before. Resolves 'replaced' when there is none.
   */
  resume(): Promise<ClipOutcome>;
  /** True once a play was refused, until `startOver`: the caller stops asking for video. */
  readonly refused: boolean;
}

export function createClipPlayer(video: ClipVideo, after: After): ClipPlayer {
  let wanted = false; // a clip should be running
  let refused = false;
  let replace = () => {}; // ends the latest start, unless it has come to its own end

  // Also turns a `play` that throws into a rejection. It is called at once, so still inside the tap.
  async function play(): Promise<void> {
    await video.play();
  }

  function letGo(): void {
    wanted = false;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  function start(): Promise<ClipOutcome> {
    replace();
    return new Promise((resolve) => {
      let isOpen = true;
      const settle = (outcome: ClipOutcome) => {
        if (!isOpen) return;
        isOpen = false;
        stopTimer();
        if (outcome === 'refused') refused = true;
        if (outcome === 'refused' || outcome === 'failed') letGo();
        resolve(outcome);
      };
      const stopTimer = after(START_MS, () => settle('failed'));
      replace = () => settle('replaced');
      play().then(
        () => settle('playing'),
        (error: unknown) => settle(isRefusal(error) ? 'refused' : 'failed'),
      );
    });
  }

  function unlock(): void {
    if (wanted) return;
    video.muted = true;
    play().catch(() => {});
    video.pause();
  }

  return {
    unlock,

    startOver() {
      refused = false;
      unlock();
    },

    show(url) {
      wanted = true;
      // Loads the clip anew, also when the address is the same.
      video.setAttribute('src', url);
      return start();
    },

    stop() {
      replace();
      letGo();
    },

    async resume() {
      if (!wanted) return 'replaced';
      video.pause();
      return start();
    },

    get refused() {
      return refused;
    },
  };
}

function isRefusal(error: unknown): boolean {
  return error instanceof Error && error.name === 'NotAllowedError';
}
