import { isAndroid } from './platform';

// The first request goes out before this first pauses, while the tap still counts as a user gesture.
async function fullscreenThenLock(root: HTMLElement): Promise<void> {
  await root.requestFullscreen({ navigationUI: 'hide' });
  await screen.orientation.lock('landscape');
}

export function enterLandscape(): void {
  if (!isAndroid() || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (typeof root.requestFullscreen !== 'function') return;
  // Without it the stage is rotated by the page instead.
  fullscreenThenLock(root).catch(() => {});
}

async function exitFullscreen(): Promise<void> {
  await document.exitFullscreen();
}

export function leaveLandscape(): void {
  try {
    if (typeof screen !== 'undefined') screen.orientation?.unlock?.();
  } catch {
    // Nothing was locked.
  }
  if (typeof document === 'undefined' || !document.fullscreenElement) return;
  exitFullscreen().catch(() => {});
}
