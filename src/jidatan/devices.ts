import { randomSeed } from '../core/deck/random';
import { deleteDeck, loadDecks, saveDeck } from '../data/decks';
import { keepStorage } from '../data/persist';
import { vibrate } from '../device/haptics';
import { enterLandscape, leaveLandscape } from '../device/landscape';
import { isIOS } from '../device/platform';
import { listenToSensors, requestSensorAccess } from '../device/sensors';
import { createSound } from '../device/sound';
import { createWakeLock } from '../device/wake-lock';
import type { DeckStore } from './library';
import type { Devices } from './runtime';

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
