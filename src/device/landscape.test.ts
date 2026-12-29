// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enterLandscape, leaveLandscape } from './landscape';

const unhandled = vi.fn();

beforeEach(() => {
  unhandled.mockClear();
  process.on('unhandledRejection', unhandled);
});

afterEach(() => {
  process.off('unhandledRejection', unhandled);
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

function stubPage(userAgent = ANDROID) {
  const requestFullscreen = vi.fn().mockResolvedValue(undefined);
  const exitFullscreen = vi.fn().mockResolvedValue(undefined);
  const lock = vi.fn().mockResolvedValue(undefined);
  const unlock = vi.fn();
  const page = {
    documentElement: { requestFullscreen },
    fullscreenElement: null as object | null,
    exitFullscreen,
  };
  vi.stubGlobal('navigator', { userAgent });
  vi.stubGlobal('document', page);
  vi.stubGlobal('screen', { orientation: { lock, unlock } });
  return { page, requestFullscreen, exitFullscreen, lock, unlock };
}

describe('enterLandscape', () => {
  it('goes fullscreen at once, then locks the orientation', async () => {
    const { requestFullscreen, lock } = stubPage();
    enterLandscape();
    expect(requestFullscreen).toHaveBeenCalledWith({ navigationUI: 'hide' });
    expect(lock).not.toHaveBeenCalled();
    await settle();
    expect(lock).toHaveBeenCalledWith('landscape');
  });

  it.each(['requestFullscreen', 'lock'] as const)('swallows a rejecting %s', async (name) => {
    const fakes = stubPage();
    fakes[name].mockRejectedValue(new Error('refused'));
    enterLandscape();
    await settle();
    expect(fakes[name]).toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('does nothing off Android', async () => {
    const { requestFullscreen, lock } = stubPage(IPHONE);
    enterLandscape();
    await settle();
    expect(requestFullscreen).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
  });

  it('does not throw without a page', () => {
    vi.stubGlobal('navigator', { userAgent: ANDROID });
    expect(() => {
      enterLandscape();
      leaveLandscape();
    }).not.toThrow();
  });
});

describe('leaveLandscape', () => {
  it('unlocks, and exits fullscreen only while in it', () => {
    const { page, exitFullscreen, unlock } = stubPage();
    leaveLandscape();
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(exitFullscreen).not.toHaveBeenCalled();
    page.fullscreenElement = {};
    leaveLandscape();
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('survives an unlock that throws and an exit that rejects', async () => {
    const { page, exitFullscreen, unlock } = stubPage();
    page.fullscreenElement = {};
    unlock.mockImplementation(() => {
      throw new Error('not locked');
    });
    exitFullscreen.mockRejectedValue(new Error('refused'));
    expect(() => leaveLandscape()).not.toThrow();
    await settle();
    expect(exitFullscreen).toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });
});
