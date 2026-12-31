// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStandalone } from './platform';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isStandalone', () => {
  const inMode = (mode: string) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === `(display-mode: ${mode})` }));

  it.each(['standalone', 'fullscreen', 'minimal-ui'])('is true in display mode %s', (mode) => {
    vi.stubGlobal('navigator', {});
    inMode(mode);

    expect(isStandalone()).toBe(true);
  });

  it('is true for an iOS app on the Home Screen', () => {
    vi.stubGlobal('navigator', { standalone: true });
    inMode('browser');

    expect(isStandalone()).toBe(true);
  });

  it('is false in a browser tab', () => {
    vi.stubGlobal('navigator', { standalone: false });
    inMode('browser');

    expect(isStandalone()).toBe(false);
  });

  it('is false without matchMedia', () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('matchMedia', undefined);

    expect(isStandalone()).toBe(false);
  });
});
