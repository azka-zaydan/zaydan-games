import { isAndroid } from './platform';

// The latest request that has not been taken back. The browser can grant one after the player has left again.
let wanted: symbol | null = null;

// The first request goes out before this first pauses, while the tap still counts as a user gesture.
async function fullscreenThenLock(root: HTMLElement, request: symbol): Promise<void> {
  await root.requestFullscreen({ navigationUI: 'hide' });
  if (wanted === null) letGo();
  // A later request does the rest itself.
  if (wanted !== request) return;
  await screen.orientation.lock('landscape');
  if (wanted === null) letGo();
}

export function enterLandscape(): void {
  if (!isAndroid() || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (typeof root.requestFullscreen !== 'function') return;
  wanted = Symbol('landscape');
  // Without it the stage is rotated by the page instead.
  fullscreenThenLock(root, wanted).catch(() => {});
}

export function leaveLandscape(): void {
  wanted = null;
  letGo();
}

function letGo(): void {
  try {
    if (typeof screen !== 'undefined') screen.orientation?.unlock?.();
  } catch {
    // Nothing was locked.
  }
  if (typeof document === 'undefined' || !document.fullscreenElement) return;
  exitFullscreen().catch(() => {});
}

async function exitFullscreen(): Promise<void> {
  await document.exitFullscreen();
}
