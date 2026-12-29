import type { SoundName } from './sound';

// Milliseconds, alternating vibration and pause. Empty: no vibration.
export const PATTERNS: Record<SoundName, readonly number[]> = {
  tick: [],
  kartu: [30],
  benar: [40, 40, 40],
  lewat: [120],
  'waktu-abis': [200, 80, 200],
};

export function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function vibrate(name: SoundName): void {
  const pattern = PATTERNS[name];
  if (pattern.length === 0 || !canVibrate()) return;
  try {
    navigator.vibrate([...pattern]);
  } catch {
    // The game goes on without vibration.
  }
}
