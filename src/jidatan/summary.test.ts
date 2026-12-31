import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../core/settings';
import { settingsSummary } from './summary';

describe('settingsSummary', () => {
  it('names the time and the tilt for the defaults', () => {
    expect(settingsSummary(DEFAULT_SETTINGS)).toEqual(['60 detik', 'tilt normal']);
  });

  it('adds whatever differs from a plain session', () => {
    expect(
      settingsSummary({
        ...DEFAULT_SETTINGS,
        secondsPerCard: null,
        jeda: false,
        jawaban: true,
        sensitivity: 'mati',
        sound: false,
      }),
    ).toEqual(['tanpa timer', 'tanpa jeda', 'liat jawaban', 'tilt mati', 'suara mati']);
  });

  it('names the answer screen only when it is on', () => {
    expect(settingsSummary({ ...DEFAULT_SETTINGS, jawaban: true })).toContain('liat jawaban');
    expect(settingsSummary(DEFAULT_SETTINGS)).not.toContain('liat jawaban');
  });

  it('names the time per turn only when there is one and nobody is named', () => {
    const turns = { ...DEFAULT_SETTINGS, turnSeconds: 90 } as const;
    expect(settingsSummary({ ...turns, jeda: false })).toEqual(['60 detik', 'giliran 90 detik', 'tanpa jeda', 'tilt normal']);
    expect(settingsSummary({ ...turns, named: true })).toEqual(['60 detik', 'pake nama', 'tilt normal']);
    expect(settingsSummary({ ...turns, turnSeconds: null })).toEqual(['60 detik', 'tilt normal']);
  });

  it('names the players only when they are on', () => {
    expect(settingsSummary({ ...DEFAULT_SETTINGS, named: true })).toEqual(['60 detik', 'pake nama', 'tilt normal']);
    expect(settingsSummary(DEFAULT_SETTINGS)).not.toContain('pake nama');
  });
});
