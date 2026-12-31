import { afterEach, expect, it, vi } from 'vitest';
import { browserGifs, browserWiki, browserWikiDownloads } from './devices';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('sends the keys of the build without the spaces around them', async () => {
  vi.stubEnv('PUBLIC_KLIPY_KEY', ' KK\n');
  vi.stubEnv('PUBLIC_GIPHY_KEY', '\tGK ');
  const asked: URL[] = [];
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(new URL(input));
    return new Response('{}');
  });
  const gifs = browserGifs();
  await gifs.search('klipy', 'x', 1);
  await gifs.search('giphy', 'x', 1);
  expect(asked[0].pathname).toBe('/api/v1/KK/gifs/search');
  expect(asked[1].searchParams.get('api_key')).toBe('GK');
});

it('offers no provider whose key is only spaces', () => {
  vi.stubEnv('PUBLIC_KLIPY_KEY', ' ');
  vi.stubEnv('PUBLIC_GIPHY_KEY', 'GK');
  expect(browserGifs().providers).toEqual(['giphy']);
});

it('gives every download 30 seconds of its own, and ends it when the player gives up', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
    const signal = init?.signal;
    if (!signal) throw new Error('no signal');
    signals.push(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  });
  const leaving = new AbortController();
  const { fetch: ask } = browserWikiDownloads(leaving.signal);

  const first = expect(ask('https://x.test/1')).rejects.toThrow();
  vi.advanceTimersByTime(20_000);
  const second = expect(ask('https://x.test/2')).rejects.toThrow();
  vi.advanceTimersByTime(9_999);
  expect(signals.map(({ aborted }) => aborted)).toEqual([false, false]);
  vi.advanceTimersByTime(1);
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  leaving.abort();
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
  await Promise.all([first, second]);
});

it('gives a search 10 seconds, and ends it when the player leaves', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
    const signal = init?.signal;
    if (!signal) throw new Error('no signal');
    signals.push(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  });
  const leaving = new AbortController();
  const { fetch: ask } = browserWiki(leaving.signal);

  const first = expect(ask('https://x.test/1')).rejects.toThrow();
  vi.advanceTimersByTime(9_999);
  expect(signals[0].aborted).toBe(false);
  const second = expect(ask('https://x.test/2')).rejects.toThrow();
  vi.advanceTimersByTime(1);
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  leaving.abort();
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]);
  await Promise.all([first, second]);
});
