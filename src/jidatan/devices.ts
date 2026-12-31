import { randomSeed } from '../core/deck/random';
import { deleteDeck, loadDecks, saveDeck } from '../data/decks';
import { deleteMedia, listMedia, loadMedia, saveMedia } from '../data/media';
import { keepStorage } from '../data/persist';
import { deflateRaw, inflateRaw } from '../device/deflate';
import { vibrate } from '../device/haptics';
import { htmlToText } from '../device/html-text';
import { enterLandscape, leaveLandscape } from '../device/landscape';
import { isIOS } from '../device/platform';
import { listenToSensors, requestSensorAccess } from '../device/sensors';
import { createSound } from '../device/sound';
import { createWakeLock } from '../device/wake-lock';
import { createGifs, type Gifs } from './gifs';
import type { DeckStore } from './library';
import type { MediaStore, UrlMaker } from './pictures';
import type { Devices } from './runtime';
import type { LinkDeps } from './share';
import { withTimeLimit, type LimitDeps } from './time-limit';
import type { WikiDeps } from './wiki';

function everyFrame(run: (now: number) => void): () => void {
  // The next frame is booked first, so that `run` can still cancel it.
  const onFrame = (now: number) => {
    id = requestAnimationFrame(onFrame);
    run(now);
  };
  let id = requestAnimationFrame(onFrame);
  return () => cancelAnimationFrame(id);
}

/** Reports each time the page is hidden or seen again. */
export function onVisibility(run: (visible: boolean) => void): () => void {
  const onChange = () => run(document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

export function after(ms: number, run: () => void): () => void {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

export function browserDevices(): Devices {
  return {
    now: () => performance.now(),
    seed: randomSeed,
    everyFrame,
    onVisibility,
    sensors: {
      // iOS reports gravity with the opposite sign.
      defaultSign: isIOS() ? -1 : 1,
      request: requestSensorAccess,
      listen: listenToSensors,
    },
    sound: createSound(),
    vibrate,
    wakeLock: createWakeLock(),
    landscape: { enter: enterLandscape, leave: leaveLandscape },
  };
}

export function browserDeckStore(): DeckStore {
  return { load: loadDecks, save: saveDeck, remove: deleteDeck, keep: keepStorage };
}

export function browserMediaStore(): MediaStore {
  return { save: saveMedia, load: loadMedia, remove: deleteMedia, list: listMedia };
}

export function browserUrlMaker(): UrlMaker {
  return {
    create: (bytes, type) => URL.createObjectURL(new Blob([bytes], { type })),
    revoke: (url) => URL.revokeObjectURL(url),
    preload(url) {
      // The body is read to its end, since an answer nobody reads may never reach the cache.
      void fetch(url)
        .then((response) => response.blob())
        .catch(() => {});
    },
  };
}

export function browserLinks(credit: LinkDeps['credit']): LinkDeps {
  return { deflate: deflateRaw, inflate: inflateRaw, credit };
}

const browserFetch: LimitDeps<ReturnType<typeof setTimeout>> = {
  fetch: (input, init) => fetch(input, init),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (timer) => clearTimeout(timer),
};

const GIF_REQUEST_MS = 10_000; // how long a provider has to answer

export function browserGifs(): Gifs {
  return createGifs({
    fetch: withTimeLimit(GIF_REQUEST_MS, browserFetch),
    online: () => navigator.onLine,
    now: () => performance.now(),
    keys: {
      klipy: import.meta.env.PUBLIC_KLIPY_KEY?.trim() ?? '',
      giphy: import.meta.env.PUBLIC_GIPHY_KEY?.trim() ?? '',
    },
    preload(url) {
      // A video element asks without CORS, and only reuses an answer that was asked for in the same way.
      void fetch(url, { mode: 'no-cors', credentials: 'omit' })
        .then((response) => response.blob())
        .catch(() => {});
    },
  });
}

const WIKI_SEARCH_MS = 10_000; // how long each request of a search may take
const WIKI_DOWNLOAD_MS = 30_000; // how long a download may take, or a lookup for a received deck

function wikiWithin(ms: number, signal?: AbortSignal): WikiDeps {
  const limited = withTimeLimit(ms, browserFetch);
  return {
    fetch: (input, init) => limited(input, { ...init, signal }),
    online: () => navigator.onLine,
    toText: htmlToText,
  };
}

/** For a search. Every request is given up after a while, or once `signal` says so. */
export function browserWiki(signal: AbortSignal): WikiDeps {
  return wikiWithin(WIKI_SEARCH_MS, signal);
}

/** As `browserWiki`, with the time a picture needs: one that hangs costs only itself. */
export function browserWikiDownloads(signal?: AbortSignal): WikiDeps {
  return wikiWithin(WIKI_DOWNLOAD_MS, signal);
}
