function userAgent(): string {
  return typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? '');
}

export function isIOS(): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent())) return true;
  // iPadOS calls itself a Mac; only the touch screen gives it away.
  return typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 0;
}

export function isAndroid(): boolean {
  return /Android/.test(userAgent());
}

/** Running as an installed app (display mode standalone, fullscreen or minimal-ui, or iOS `navigator.standalone`). */
export function isStandalone(): boolean {
  if (typeof navigator !== 'undefined' && 'standalone' in navigator && navigator.standalone === true) {
    return true;
  }
  if (typeof matchMedia !== 'function') return false;
  return ['standalone', 'fullscreen', 'minimal-ui'].some(
    (mode) => matchMedia(`(display-mode: ${mode})`).matches,
  );
}

/** false only when the device is sure to have no connection. */
export function isOnline(): boolean {
  return navigator.onLine;
}

function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

export function hasFinePointer(): boolean {
  return matches('(pointer: fine)');
}

export function hasCoarsePointer(): boolean {
  return matches('(pointer: coarse)');
}

/** Whether the device is set to show less motion. */
export function prefersReducedMotion(): boolean {
  return matches('(prefers-reduced-motion: reduce)');
}

/** Reports whether the screen is upright now, and again each time that changes. */
export function onPortrait(run: (portrait: boolean) => void): () => void {
  if (typeof matchMedia !== 'function') return () => {};
  const query = matchMedia('(orientation: portrait)');
  const report = () => run(query.matches);
  report();
  query.addEventListener('change', report);
  return () => query.removeEventListener('change', report);
}
