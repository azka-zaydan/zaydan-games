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
  it.each(['CompressionStream', 'DecompressionStream'])('needs a %s that knows raw deflate', (name) => {
    vi.stubGlobal(
      name,
      class {
        constructor(format: string) {
          if (format === 'deflate-raw') throw new TypeError('unsupported format');
        }
      },
    );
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
  it('refuses a megabyte that travels as a kilobyte', async () => {
    const deflated = await deflateRaw(new Uint8Array(1024 * 1024));
    expect(deflated.length).toBeLessThan(2048);
    expect(await inflateRaw(deflated, 1000)).toBeNull();
  });
  it('gives the browser small parts, and no more of them once the maximum is passed', async () => {
    // Bytes that do not get smaller, so that there are many parts. Node takes in some 128 KB ahead of what is read.
    let state = 1;
    const noise = Uint8Array.from({ length: 1024 * 1024 }, () => (state = (state * 48271) % 2147483647) >> 8);
    const deflated = await deflateRaw(noise);
    const parts = vi.spyOn(deflated, 'slice');
    expect(await inflateRaw(deflated, 1000)).toBeNull();
    const given = parts.mock.results.map(({ value }) => (value instanceof Uint8Array ? value.length : 0));
    expect(Math.max(...given)).toBe(512);
    expect(given.length * 512).toBeLessThan(deflated.length / 4);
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
