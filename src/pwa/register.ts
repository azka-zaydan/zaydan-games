let registration: ServiceWorkerRegistration | undefined;
let announced = false;
const listeners = new Set<() => void>();

// Without a controller this is the first install, which is not an update.
function isUpdateReady(): boolean {
  return Boolean(registration?.waiting && navigator.serviceWorker.controller);
}

function announceIfReady(): void {
  if (!isUpdateReady()) return;
  announced = true;
  listeners.forEach((listener) => listener());
}

function watch(found: ServiceWorkerRegistration): void {
  registration = found;

  const followInstalling = () => {
    const worker = found.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') announceIfReady();
    });
  };
  followInstalling();
  found.addEventListener('updatefound', followInstalling);
  announceIfReady();

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      // Rejects while offline; the next time the page is shown tries again.
      if (document.visibilityState === 'visible') found.update().catch(() => {});
    });
  }
}

export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then(watch)
    // The site works without a worker, only without offline support.
    .catch(() => {});
}

export function onUpdateReady(listener: () => void): () => void {
  listeners.add(listener);
  if (isUpdateReady()) listener();
  return () => {
    listeners.delete(listener);
  };
}

function reload(): void {
  window.location.reload();
}

export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting) {
    // Another tab already switched to the new worker, so a reload is all that is left.
    if (announced) reload();
    return;
  }
  // The same function reference is only added once, however often the button is pressed.
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  waiting.postMessage({ type: 'SKIP_WAITING' });
}
