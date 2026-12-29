import { describe, expect, it } from 'vitest';
import { format, t } from './index';
import { id } from './id';

describe('t', () => {
  it('returns the text for a key', () => {
    expect(t('hub.play')).toBe('main');
  });
});

describe('format', () => {
  it('fills named placeholders, including repeats', () => {
    expect(format('{n} kartu', { n: 12 })).toBe('12 kartu');
    expect(format('{a} dan {a}', { a: 'x' })).toBe('x dan x');
  });
  it('leaves an unfilled placeholder visible instead of throwing', () => {
    expect(format('{n} kartu', {})).toBe('{n} kartu');
  });
});

describe('dictionary', () => {
  it('has no empty entries and no exclamation marks', () => {
    for (const [key, text] of Object.entries(id)) {
      expect(text.trim().length, key).toBeGreaterThan(0);
      expect(text.includes('!'), key).toBe(false);
    }
  });
});
