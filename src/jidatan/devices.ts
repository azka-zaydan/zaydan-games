import { randomSeed } from '../core/deck/random';
import { deleteDeck, loadDecks, saveDeck } from '../data/decks';
import { deleteMedia, listMedia, loadMedia, saveMedia } from '../data/media';
import { keepStorage } from '../data/persist';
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

function onVisibility(run: (visible: boolean) => void): () => void {
  const onChange = () => run(document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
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

const GIF_REQUEST_MS = 10_000;

/** Gives the request up when its whole answer is not in by then. */
async function fetchInTime(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  // Not `AbortSignal.timeout`, which older browsers do not have.
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), GIF_REQUEST_MS);
  try {
    const response = await fetch(input, { ...init, signal: limit.signal });
    // The body is read here, since it can stall as well after the status is in.
    return new Response(await response.blob(), response);
  } finally {
    clearTimeout(timer);
  }
}

export function browserGifs(): Gifs {
  return createGifs({
    fetch: fetchInTime,
    online: () => navigator.onLine,
    keys: {
      klipy: import.meta.env.PUBLIC_KLIPY_KEY ?? '',
      giphy: import.meta.env.PUBLIC_GIPHY_KEY ?? '',
    },
    preload(url) {
      // A video element asks without CORS, and only reuses an answer that was asked for in the same way.
      void fetch(url, { mode: 'no-cors', credentials: 'omit' })
        .then((response) => response.blob())
        .catch(() => {});
    },
  });
}

/** Every request is given up once `signal` says so. */
export function browserWiki(signal: AbortSignal): WikiDeps {
  return {
    fetch: (input, init) => fetch(input, { ...init, signal }),
    online: () => navigator.onLine,
    toText: htmlToText,
  };
}
