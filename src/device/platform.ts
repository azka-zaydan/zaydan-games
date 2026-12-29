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

function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

export function hasFinePointer(): boolean {
  return matches('(pointer: fine)');
}

export function hasCoarsePointer(): boolean {
  return matches('(pointer: coarse)');
}
