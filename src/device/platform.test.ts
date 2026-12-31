// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAndroid, isIOS, isStandalone } from './platform';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isIOS and isAndroid', () => {
  const SAFARI = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

  it.each([
    [
      'an iPhone',
      { userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) ${SAFARI}`, platform: 'iPhone', maxTouchPoints: 5 },
      'ios',
    ],
    [
      'an iPad',
      { userAgent: `Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) ${SAFARI}`, platform: 'iPad', maxTouchPoints: 5 },
      'ios',
    ],
    ['an iPad that calls itself a Mac', { userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 }, 'ios'],
    ['a Mac', { userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }, null],
    [
      'an Android phone',
      {
        userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv81',
        maxTouchPoints: 5,
      },
      'android',
    ],
    [
      'a Windows laptop with a touch screen',
      {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        platform: 'Win32',
        maxTouchPoints: 10,
      },
      null,
    ],
    ['a browser that tells nothing', {}, null],
    ['no browser at all', undefined, null],
  ] as const)('know %s', (_, navigator, system) => {
    vi.stubGlobal('navigator', navigator);

    expect({ ios: isIOS(), android: isAndroid() }).toEqual({ ios: system === 'ios', android: system === 'android' });
  });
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
