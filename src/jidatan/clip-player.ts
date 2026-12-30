// Plays the clips of GIF cards, one after another in one video element. A phone lets a video start by itself only
// after it was played inside a tap once, and that holds for the element, not for the page.

/**
 * What came of a play: 'refused' when the browser does not let the video start without a tap, 'failed' when this clip
 * cannot be played, 'replaced' when something else took its place first.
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
  /** Plays `url` from its start. Resolves once it runs, or with why it does not. A newer call or `stop` makes an older one resolve 'replaced'. */
  show(url: string): Promise<ClipOutcome>;
  /** Stops and lets go of the clip. */
  stop(): void;
  /**
   * For when the page is seen again: starts the clip that should be running, and takes over from the call that
   * started it before. Resolves 'replaced' when there is none.
   */
  resume(): Promise<ClipOutcome>;
  /** True once a play was refused: the caller stops asking for video. */
  readonly refused: boolean;
}

export function createClipPlayer(video: ClipVideo): ClipPlayer {
  let wanted = false; // a clip should be running
  let refused = false;
  let replace = () => {}; // ends the latest start, unless it has come to its own end

  // Also turns a `play` that throws into a rejection. It is called at once, so still inside the tap.
  async function play(): Promise<void> {
    await video.play();
  }

  function start(): Promise<ClipOutcome> {
    replace();
    return new Promise((resolve) => {
      let isLatest = true;
      replace = () => {
        isLatest = false;
        resolve('replaced');
      };
      play().then(
        () => resolve('playing'),
        (error: unknown) => {
          if (!isLatest) return;
          const outcome = outcomeOf(error);
          if (outcome === 'refused') refused = true;
          // A clip that was only interrupted can be resumed.
          if (outcome !== 'replaced') wanted = false;
          resolve(outcome);
        },
      );
    });
  }

  return {
    unlock() {
      if (wanted) return;
      video.muted = true;
      play().catch(() => {});
      video.pause();
    },

    show(url) {
      wanted = true;
      // Loads the clip anew, also when the address is the same.
      video.setAttribute('src', url);
      return start();
    },

    stop() {
      wanted = false;
      replace();
      video.pause();
      video.removeAttribute('src');
      video.load();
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

function outcomeOf(error: unknown): Exclude<ClipOutcome, 'playing'> {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError') return 'refused';
  return name === 'AbortError' ? 'replaced' : 'failed';
}
