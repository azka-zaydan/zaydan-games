// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canVibrate, vibrate } from './haptics';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('vibrate', () => {
  it('vibrates the pattern of the sound', () => {
    const spy = vi.fn();
    vi.stubGlobal('navigator', { vibrate: spy });
    expect(canVibrate()).toBe(true);
    vibrate('benar');
    expect(spy).toHaveBeenCalledWith([40, 40, 40]);
  });

  it('leaves the motor alone for an empty pattern', () => {
    const spy = vi.fn();
    vi.stubGlobal('navigator', { vibrate: spy });
    vibrate('tick');
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not throw without the API', () => {
    vi.stubGlobal('navigator', {});
    expect(canVibrate()).toBe(false);
    expect(() => vibrate('benar')).not.toThrow();
  });

  it('does not throw when the browser refuses', () => {
    vi.stubGlobal('navigator', {
      vibrate: () => {
        throw new Error('blocked');
      },
    });
    expect(() => vibrate('benar')).not.toThrow();
  });
});
