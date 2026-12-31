import { watchUpdates, type ReloadNote } from './update';

const RELOAD_KEY = 'hub.reload';

/** The build that `integrations/service-worker.ts` wrote into the page. */
function pageBuild(): string | null {
  return document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? null;
}

function askBuild(worker: ServiceWorker | null): Promise<string> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }: MessageEvent<unknown>) => {
      port1.close();
      if (typeof data === 'string') resolve(data);
    };
    worker?.postMessage({ type: 'VERSION' }, [port2]);
  });
}

// The storage of the tab throws where the browser keeps it closed.
function lastReload(): ReloadNote | null {
  try {
    const note: unknown = JSON.parse(sessionStorage.getItem(RELOAD_KEY) ?? 'null');
    if (typeof note !== 'object' || note === null || !('at' in note) || typeof note.at !== 'number') return null;
    return { at: note.at, build: 'build' in note && typeof note.build === 'string' ? note.build : null };
  } catch {
    return null;
  }
}

function noteReload(note: ReloadNote): boolean {
  try {
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify(note));
    return true;
  } catch {
    return false;
  }
}

/** Call once when the page loads. */
export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  let focused: Element | null = null; // what loses the focus while the page takes no input
  watchUpdates(workers.register('/sw.js', { scope: '/' }), {
    controlled: workers.controller !== null,
    onControl: (run) => workers.addEventListener('controllerchange', run),
    onVisible: (run) =>
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') run();
      }),
    onAddress: (run) => window.addEventListener('hashchange', run),
    reload: () => location.reload(),
    stop: () => window.stop(),
    freeze: () => {
      focused = document.activeElement;
      document.body.inert = true;
    },
    thaw: () => {
      document.body.inert = false;
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    },
    onRestored: (run) =>
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) run();
      }),
    build: pageBuild(),
    workerBuild: () => askBuild(workers.controller),
    now: () => Date.now(),
    after: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    lastReload,
    noteReload,
  });
}
