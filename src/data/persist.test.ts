// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepStorage } from './persist';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keepStorage', () => {
  it('resolves true when the browser agrees', async () => {
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.resolve(true) } });
    expect(await keepStorage()).toBe(true);
  });

  it.each([
    ['says no', { storage: { persist: () => Promise.resolve(false) } }],
    ['rejects', { storage: { persist: () => Promise.reject(new Error('no')) } }],
    [
      'throws',
      {
        storage: {
          persist() {
            throw new Error('no');
          },
        },
      },
    ],
    ['has no persist', { storage: {} }],
    ['has no storage manager', {}],
  ])('resolves false when the browser %s', async (_, navigator) => {
    vi.stubGlobal('navigator', navigator);
    expect(await keepStorage()).toBe(false);
  });
});
