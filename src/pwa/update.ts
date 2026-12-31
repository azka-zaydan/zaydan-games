// When a newer version of the site takes the page over. Nobody is asked: it happens as soon as a reload would lose
// nothing. The worker, the page and the timer arrive as arguments.

export interface UpdatePage {
  controlled: boolean; // a worker answers for the page as it loads
  onControl(run: () => void): void; // another worker, or the first one, has taken control
  onVisible(run: () => void): void; // the page has come back to the front
  onAddress(run: () => void): void; // what stands behind the `#` of the address has changed
  reload(): void;
  stop(): void; // gives up a reload that is under way
  freeze(): void; // from now on no tap, key or paste reaches the page
  thaw(): void; // and now they do again
  onRestored(run: () => void): void; // the browser shows the page again as it was left
  build: string | null; // the build the page is of
  workerBuild(): Promise<string>; // that of the worker that answers for the page; an old worker never says
  now(): number; // goes on from one load to the next
  after: After;
  // Kept for as long as the tab is open. `noteReload` says whether it was.
  lastReload(): ReloadNote | null;
  noteReload(note: ReloadNote): boolean;
}

type After = (ms: number, run: () => void) => () => void;

export interface ReloadNote {
  at: number;
  build: string | null; // of the worker, when the reload was because the page had another one
}

// Hosts that serve different workers for a while must not make a page load again and again.
const RELOAD_GAP_MS = 60_000;

const RECOVER_MS = 10_000; // how long a reload may take before the page is given back

const VERSION_MS = 10_000; // how long somebody with a link of a later version is told to wait

let registration: ServiceWorkerRegistration | undefined;
let page: UpdatePage | undefined;
let controlled = false;
let busy = false; // a page that never says so is at rest
let changed = false; // the page still runs the version of the worker it had before
let stale: string | null = null; // the build of the worker, when the page came with another one
let timing = false; // a timer runs until the gap is over
let reloading = false;
let tried = -Infinity; // when this page last asked for a reload, also where that cannot be stored
let stopTimer = () => {}; // of the reload that is under way
const recovered = new Set<() => void>();

/** How long it takes until the page may be loaded again. */
function gapLeft(): number {
  if (!page) return 0;
  const since = page.now() - Math.max(tried, page.lastReload()?.at ?? -Infinity);
  return since >= 0 && since < RELOAD_GAP_MS ? RELOAD_GAP_MS - since : 0;
}

function leave(from: UpdatePage): void {
  const at = from.now();
  const noted = from.noteReload({ at, build: changed ? null : stale });
  if (!changed && !noted) {
    stale = null; // nothing would stop the next load from doing the same
    return;
  }
  tried = at;
  reloading = true;
  from.freeze();
  go(from);
}

function go(from: UpdatePage): void {
  stopTimer();
  from.reload();
  stopTimer = from.after(RECOVER_MS, recover);
}

/**
 * Gives the page back when its reload did not happen: the player stopped it or went back, or the browser ignores it.
 * The next try waits out the minute.
 */
function recover(): void {
  if (!page || !reloading) return;
  stopTimer();
  page.stop(); // first, or a late reload would throw away what the player does from here on
  page.thaw();
  reloading = false;
  for (const run of recovered) run();
}

function takeOver(): void {
  if (!page || busy || reloading) return;
  // Without control a waiting worker is the first install, which is not an update.
  const wants = changed || stale !== null;
  if (!wants && !(controlled && registration?.waiting)) return;
  const left = gapLeft();
  if (left > 0) {
    if (timing) return;
    timing = true;
    page.after(left, () => {
      timing = false;
      takeOver();
    });
  } else if (wants) {
    leave(page);
  } else {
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
export function watchUpdates(registering: Promise<ServiceWorkerRegistration>, from: UpdatePage): void {
  page = from;
  controlled = from.controlled;
  from.onControl(() => {
    if (controlled) changed = true;
    controlled = true;
    takeOver();
  });
  from.onVisible(() => {
    takeOver();
    look();
  });
  from.onAddress(() => {
    // A reload that is under way goes to the address as it was, and would lose a link that has come since.
    if (reloading) go(from);
  });
  from.onRestored(recover);
  // The site works without a worker, only without offline support.
  registering.then(follow).catch(() => {});
  if (controlled) void compareBuilds(from).catch(() => {});
}

/**
 * Another tab can bring the new worker while this page is loading. It is then of the old version, but too late to hear
 * of the change.
 */
async function compareBuilds(from: UpdatePage): Promise<void> {
  const build = await from.workerBuild();
  if (from.build === null || build === from.build || from.lastReload()?.build === build) return;
  stale = build;
  takeOver();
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

/** Runs `run` each time a reload did not happen and the page goes on. Returns how to stop. */
export function onRecover(run: () => void): () => void {
  recovered.add(run);
  return () => void recovered.delete(run);
}

/**
 * Looks for a newer version at once. `onNone` runs when after a while there is none, or the page is too busy for it.
 * One that only has to wait out the minute between two reloads is still coming. Returns how to stop waiting.
 */
export function askForVersion(after: After, onNone: () => void): () => void {
  look();
  let stop = () => {};
  const check = () => {
    if (reloading) {
      stop = after(RECOVER_MS, check); // it may not happen
      return;
    }
    const there = changed || stale !== null || (controlled && Boolean(registration?.waiting));
    if (busy || !there) onNone();
    else takeOver(); // also sees to the next try, when the last one did not work
  };
  stop = after(VERSION_MS, check);
  return () => stop();
}
