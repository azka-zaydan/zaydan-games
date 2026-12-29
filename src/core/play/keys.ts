import type { Phase } from '../session/machine';

export type PlayAction = 'benar' | 'lewat' | 'lanjut' | 'udahan';

// `key` is a `KeyboardEvent.key` value.
export function keyAction(phase: Phase['name'], key: string): PlayAction | null {
  if (phase === 'rekap') return null;
  if (key === 'Escape') return 'udahan';
  switch (phase) {
    case 'kartu':
      if (key === 'ArrowDown' || key === ' ') return 'benar';
      return key === 'ArrowUp' ? 'lewat' : null;
    case 'siap':
    case 'jeda':
    case 'jawaban':
      return key === 'Enter' || key === ' ' ? 'lanjut' : null;
    case 'hitung':
    case 'kilas':
      return null;
  }
}
