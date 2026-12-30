// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canDeflate, deflateRaw, inflateRaw } from './deflate';

afterEach(() => {
  vi.unstubAllGlobals();
});

const TEXT = new TextEncoder().encode('cilok, cireng, cimol. '.repeat(50));

describe('canDeflate', () => {
  it('needs both directions', () => {
    expect(canDeflate()).toBe(true);
    vi.stubGlobal('DecompressionStream', undefined);
    expect(canDeflate()).toBe(false);
  });
});

describe('deflateRaw', () => {
  it('makes bytes smaller, and inflateRaw gives them back', async () => {
    const deflated = await deflateRaw(TEXT);
    expect(deflated.length).toBeLessThan(TEXT.length / 4);
    expect(await inflateRaw(deflated, TEXT.length)).toEqual(TEXT);
  });
  it('rejects when the browser cannot', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    await expect(deflateRaw(TEXT)).rejects.toThrow();
  });
});

describe('inflateRaw', () => {
  it('gives null for more than the maximum', async () => {
    expect(await inflateRaw(await deflateRaw(TEXT), TEXT.length - 1)).toBeNull();
  });
  it('stops reading once the maximum is passed', async () => {
    const cancelled = vi.fn();
    let given = 0;
    vi.stubGlobal(
      'DecompressionStream',
      class {
        writable = new WritableStream();
        readable = new ReadableStream({
          pull(controller) {
            given += 1;
            controller.enqueue(new Uint8Array(10));
          },
          cancel: cancelled,
        });
      },
    );
    expect(await inflateRaw(TEXT, 25)).toBeNull();
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(given).toBeLessThan(6);
  });
  it('gives null for what is not a whole stream', async () => {
    const deflated = await deflateRaw(TEXT);
    expect(await inflateRaw(Uint8Array.of(255, 255, 255, 255), 1000)).toBeNull();
    expect(await inflateRaw(new Uint8Array(), 1000)).toBeNull();
    expect(await inflateRaw(deflated.slice(0, -1), 10_000)).toBeNull();
    expect(await inflateRaw(Uint8Array.of(...deflated, 0), 10_000)).toBeNull();
  });
  it('gives null when the browser cannot', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    expect(await inflateRaw(TEXT, 1000)).toBeNull();
  });
});
