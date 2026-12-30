import { afterEach, expect, it, vi } from 'vitest';
import { browserGifs } from './devices';

afterEach(() => {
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
