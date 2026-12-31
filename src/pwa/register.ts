import { watchUpdates } from './update';

/** Call once when the page loads. */
export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  watchUpdates(workers.register('/sw.js', { scope: '/' }), {
    controlled: workers.controller !== null,
    onControl: (run) => workers.addEventListener('controllerchange', run),
    onVisible: (run) =>
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') run();
      }),
    reload: () => location.reload(),
  });
}
