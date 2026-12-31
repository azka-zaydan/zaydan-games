// When a newer version of the site takes the page over. Nobody is asked: it happens as soon as a reload would lose
// nothing. The worker, the page and the timer arrive as arguments.

export interface UpdatePage {
  controlled: boolean; // a worker answers for the page as it loads
  onControl(run: () => void): void; // another worker, or the first one, has taken control
  onVisible(run: () => void): void; // the page has come back to the front
  reload(): void;
}

const VERSION_MS = 10_000; // how long somebody with a link of a later version is told to wait

let registration: ServiceWorkerRegistration | undefined;
let reload = () => {};
let controlled = false;
let busy = false; // a page that never says so is at rest
let changed = false; // the page still runs the version of the worker it had before
let reloading = false;

function takeOver(): void {
  if (busy || reloading) return;
  if (changed) {
    reloading = true;
    reload();
  } else if (controlled) {
    // Without control this is the first install, which is not an update.
    registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
  }
}

function look(): void {
  // Rejects while offline; the next time the page is shown tries again. A first visit has the newest version.
  if (controlled) registration?.update().catch(() => {});
}

function follow(found: ServiceWorkerRegistration): void {
  registration = found;
  const followInstalling = () => {
    const worker = found.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') takeOver();
    });
  };
  followInstalling();
  found.addEventListener('updatefound', followInstalling);
  takeOver();
  look();
}

/** Call once when the page loads. */
export function watchUpdates(registering: Promise<ServiceWorkerRegistration>, page: UpdatePage): void {
  reload = page.reload;
  controlled = page.controlled;
  page.onControl(() => {
    if (controlled) changed = true;
    controlled = true;
    takeOver();
  });
  page.onVisible(() => {
    takeOver();
    look();
  });
  // The site works without a worker, only without offline support.
  registering.then(follow).catch(() => {});
}

/** Says whether a reload would lose something now. An update waits for as long as it would. */
export function setBusy(now: boolean): void {
  busy = now;
  takeOver();
}

/** The page is about to go away for a new version, so nothing may be taken out of the address any more. */
export function isReloading(): boolean {
  return reloading;
}

/**
 * Looks for a newer version at once. `onNone` runs when the page is not about to reload for one after a while.
 * Returns how to stop waiting.
 */
export function askForVersion(after: (ms: number, run: () => void) => () => void, onNone: () => void): () => void {
  look();
  return after(VERSION_MS, () => {
    const coming = !busy && controlled && Boolean(registration?.waiting);
    if (!coming && !reloading) onNone();
  });
}
