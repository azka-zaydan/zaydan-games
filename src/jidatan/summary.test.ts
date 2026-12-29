import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../core/settings';
import { settingsSummary } from './summary';

describe('settingsSummary', () => {
  it('names the time and the tilt for the defaults', () => {
    expect(settingsSummary(DEFAULT_SETTINGS)).toBe('60 detik · tilt normal');
  });

  it('adds whatever differs from a plain session', () => {
    expect(
      settingsSummary({
        ...DEFAULT_SETTINGS,
        secondsPerCard: null,
        jeda: false,
        nonstop: true,
        sensitivity: 'mati',
        sound: false,
      }),
    ).toBe('tanpa timer · tanpa jeda · nonstop · tilt mati · suara mati');
  });
});
