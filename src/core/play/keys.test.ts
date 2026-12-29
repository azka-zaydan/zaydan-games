import { describe, expect, it } from 'vitest';
import type { Phase } from '../session/machine';
import { keyAction, type PlayAction } from './keys';

const KEYS = ['Escape', 'ArrowDown', ' ', 'ArrowUp', 'Enter'] as const;
type Row = readonly [PlayAction | null, PlayAction | null, PlayAction | null, PlayAction | null, PlayAction | null];

const waiting: Row = ['udahan', null, 'lanjut', null, 'lanjut'];
const busy: Row = ['udahan', null, null, null, null];

const TABLE: Record<Phase['name'], Row> = {
  siap: waiting,
  jeda: waiting,
  jawaban: waiting,
  kartu: ['udahan', 'benar', 'benar', 'lewat', null],
  hitung: busy,
  kilas: busy,
  rekap: [null, null, null, null, null],
};

const phases = Object.keys(TABLE) as Phase['name'][];
const cells = phases.flatMap((phase) => KEYS.map((key, column) => [phase, key, TABLE[phase][column]] as const));

describe('keyAction', () => {
  it.each(cells)('in %s, "%s" gives %s', (phase, key, action) => {
    expect(keyAction(phase, key)).toBe(action);
  });

  it.each(['a', 'Spacebar', 'escape'])('ignores "%s" in every phase', (key) => {
    for (const phase of phases) expect(keyAction(phase, key)).toBeNull();
  });
});
