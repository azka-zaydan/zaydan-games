import { describe, expect, it } from 'vitest';
import type { GifProvider } from '../core/deck/types';
import giphyByIds from '../core/media/fixtures/giphy-by-ids.json';
import giphySearch from '../core/media/fixtures/giphy-search.json';
import klipyItems from '../core/media/fixtures/klipy-items.json';
import klipySearch from '../core/media/fixtures/klipy-search.json';
import { parseGifLookup, type Clip, type GifRef } from '../core/media/gif';
import { deepFreeze } from '../core/test-support';
import { createGifs, type GifDeps } from './gifs';

const klipy = (id: string): GifRef => ({ provider: 'klipy', id });
const giphy = (id: string): GifRef => ({ provider: 'giphy', id });
const numbered = (count: number, from = 1) => Array.from({ length: count }, (_, i) => klipy(`${from + i}`));

const KLIPY_ID = '3891409803962142'; // in the recorded search and in the recorded lookup
const GIPHY_ID = 'VkpfO6W4D7yB7vSjXy';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function recordedClip(provider: GifProvider, reply: unknown): Clip {
  const clip = parseGifLookup(provider, reply)?.[0];
  if (!clip) throw new Error('the recorded reply has no clip');
  return clip;
}
const KLIPY_CLIP = recordedClip('klipy', klipyItems);
const GIPHY_CLIP = recordedClip('giphy', giphyByIds);

const idsOf = (url: string) => new URL(url).searchParams.get('ids')?.split(',') ?? [];

/** Answers with the recorded replies; a lookup finds every ID it asks for, except those in `gone`. */
function recorded(url: string, gone: readonly string[] = []): Response {
  const { host, pathname } = new URL(url);
  const isKlipy = host === 'api.klipy.com';
  if (pathname.endsWith('/search')) return json(isKlipy ? klipySearch : giphySearch);
  const ids = idsOf(url).filter((id) => !gone.includes(id));
  if (isKlipy) {
    const [item] = klipyItems.data.data;
    return json({ ...klipyItems, data: { ...klipyItems.data, data: ids.map((id) => ({ ...item, id: Number(id) })) } });
  }
  const [item] = giphyByIds.data;
  return json({ ...giphyByIds, data: ids.map((id) => ({ ...item, id })) });
}

/** `answer` can be replaced on the way. */
function setUp(over: Partial<GifDeps> = {}) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const preloaded: string[] = [];
  const net: { online: boolean; answer: (url: string) => Response | Promise<Response> } = {
    online: true,
    answer: (url) => recorded(url),
  };
  const gifs = createGifs({
    fetch: async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      return net.answer(url);
    },
    online: () => net.online,
    keys: { klipy: 'KK', giphy: 'GK' },
    preload: (url) => {
      preloaded.push(url);
    },
    ...over,
  });
  return { gifs, calls, preloaded, net };
}

/** Holds back every answer from now on until the returned function is called. */
function holdAnswers(net: ReturnType<typeof setUp>['net']): () => void {
  const { answer } = net;
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  net.answer = async (url) => {
    await released;
    return answer(url);
  };
  return release;
}

const throwing = (): Response => {
  throw new TypeError('Failed to fetch');
};

const givenUp = (): Response => {
  throw new DOMException('The operation was aborted.', 'AbortError');
};

const failures: [string, () => Response, string][] = [
  ['a 429', () => json({}, 429), 'limit'],
  ['a 500', () => json({}, 500), 'failed'],
  ['a good reply with a status of 500', () => json(klipySearch, 500), 'failed'],
  ['a request that fails', throwing, 'failed'],
  ['a request that is given up', givenUp, 'failed'],
  ['a reply that is not JSON', () => new Response('<!doctype html>'), 'failed'],
  ['a failure reported with a status of 200', () => json({ result: false }), 'failed'],
];

describe('search', () => {
  it('gives the clips of a page and whether there are more', async () => {
    const { gifs } = setUp();
    const found = await gifs.search('klipy', 'kucing', 1);
    expect(found).toMatchObject({ ok: true, more: true });
    expect(found.ok && found.clips.map(({ id }) => id)).toEqual([KLIPY_ID, '8086702863989470', '8679151651012575']);
    expect(found.ok && found.clips[0]).toStrictEqual(KLIPY_CLIP);
  });

  it('asks once for the same search, however it is typed', async () => {
    const { gifs, calls } = setUp();
    const first = await gifs.search('klipy', 'kucing lucu', 1);
    expect(await gifs.search('klipy', '  kucing \n lucu ', 1)).toStrictEqual(first);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]?.url ?? '').searchParams.get('q')).toBe('kucing lucu');
  });

  it('asks once for two identical searches that overlap', async () => {
    const { gifs, calls } = setUp();
    const [first, second] = await Promise.all([gifs.search('giphy', 'x', 1), gifs.search('giphy', 'x', 1)]);
    expect(first.ok).toBe(true);
    expect(second).toStrictEqual(first);
    expect(calls).toHaveLength(1);
  });

  it('asks again for another provider, query or page', async () => {
    const { gifs, calls } = setUp();
    await gifs.search('klipy', 'x', 1);
    await gifs.search('giphy', 'x', 1);
    await gifs.search('klipy', 'y', 1);
    await gifs.search('klipy', 'x', 2);
    expect(calls).toHaveLength(4);
  });

  it('gives a remembered answer while offline', async () => {
    const { gifs, net } = setUp();
    const first = await gifs.search('klipy', 'x', 1);
    net.online = false;
    expect(await gifs.search('klipy', 'x', 1)).toStrictEqual(first);
  });

  it.each(failures)('says why it has nothing after %s, and asks again the next time', async (_, answer, reason) => {
    const { gifs, calls, net } = setUp();
    const { answer: good } = net;
    net.answer = answer;
    expect(await gifs.search('klipy', 'x', 1)).toStrictEqual({ ok: false, reason });
    net.answer = good;
    expect((await gifs.search('klipy', 'x', 1)).ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('makes no request while offline, and asks once online', async () => {
    const { gifs, calls, net } = setUp();
    net.online = false;
    expect(await gifs.search('klipy', 'x', 1)).toStrictEqual({ ok: false, reason: 'offline' });
    expect(calls).toEqual([]);
    net.online = true;
    expect((await gifs.search('klipy', 'x', 1)).ok).toBe(true);
  });

  it('makes no request to a provider without a key', async () => {
    const { gifs, calls } = setUp({ keys: { klipy: '', giphy: 'GK' } });
    expect(await gifs.search('klipy', 'x', 1)).toStrictEqual({ ok: false, reason: 'failed' });
    expect(calls).toEqual([]);
    expect((await gifs.search('giphy', 'x', 1)).ok).toBe(true);
  });

  it('finds nothing for a blank query, without a request', async () => {
    const { gifs, calls } = setUp();
    for (const blank of ['', ' \n ', '\u200B', ' \u200D ']) {
      expect(await gifs.search('klipy', blank, 1)).toStrictEqual({ ok: true, clips: [], more: false });
    }
    expect(calls).toEqual([]);
  });

  it('remembers every clip it found by its ID', async () => {
    const { gifs, calls } = setUp();
    const found = await gifs.search('giphy', 'x', 1);
    if (!found.ok) throw new Error('nothing found');
    for (const clip of found.clips) expect(await gifs.find(giphy(clip.id))).toStrictEqual(clip);
    expect(calls).toHaveLength(1);
  });
});

it('tells a provider nothing about the player', async () => {
  const { gifs, calls } = setUp();
  await gifs.search('klipy', 'x', 1);
  await gifs.search('giphy', 'x', 1);
  await gifs.resolve([klipy('1'), giphy('a')]);
  expect(calls).toHaveLength(4);
  for (const { url, init } of calls) {
    expect(init).toStrictEqual({ credentials: 'omit' });
    expect(url).not.toMatch(/customer_id|random_id/);
  }
});

describe('resolve', () => {
  it('asks per provider and per 50 IDs, and never again for what it knows', async () => {
    const { gifs, calls } = setUp();
    const refs = deepFreeze([...numbered(120), giphy('a'), giphy('b'), giphy('c')]);
    await gifs.resolve(refs);
    const asked = calls.map(({ url }) => [new URL(url).host, idsOf(url).length]);
    expect(asked).toHaveLength(4);
    expect(asked).toEqual(
      expect.arrayContaining([
        ['api.klipy.com', 50],
        ['api.klipy.com', 50],
        ['api.klipy.com', 20],
        ['api.giphy.com', 3],
      ]),
    );
    expect(new Set(calls.flatMap(({ url }) => idsOf(url))).size).toBe(123);
    await gifs.resolve(refs);
    expect(calls).toHaveLength(4);
    expect(await gifs.find(klipy('120'))).toMatchObject({ provider: 'klipy', id: '120' });
  });

  it('asks for an ID given twice once, and for one that cannot be an ID never', async () => {
    const { gifs, calls } = setUp();
    await gifs.resolve([klipy('1'), klipy('bukan'), klipy('1'), giphy('a-b')]);
    expect(calls.map(({ url }) => idsOf(url))).toEqual([['1']]);
    expect(await gifs.find(giphy('a-b'))).toBeNull();
    await gifs.resolve([]);
    expect(calls).toHaveLength(1);
  });

  it('asks for each ID once when calls overlap, and each call waits for all of its own', async () => {
    const { gifs, calls, net } = setUp();
    const release = holdAnswers(net);
    const first = gifs.resolve([klipy('1'), klipy('2')]);
    const second = gifs.resolve([klipy('2'), klipy('3')]);
    const shared = gifs.find(klipy('1'));
    release();
    await Promise.all([first, second]);
    expect(calls.map(({ url }) => idsOf(url))).toEqual([['1', '2'], ['3']]);
    expect(await shared).toMatchObject({ id: '1' });
    expect(calls).toHaveLength(2);
  });

  it('keeps what one request found when another one fails', async () => {
    const { gifs, calls, net } = setUp();
    net.answer = (url) => (new URL(url).host === 'api.giphy.com' ? throwing() : recorded(url));
    await gifs.resolve([klipy('1'), giphy('a')]);
    expect(await gifs.find(klipy('1'))).toMatchObject({ id: '1' });
    expect(calls).toHaveLength(2);
  });

  it('makes no request while offline or without a key', async () => {
    const { gifs, calls, net } = setUp({ keys: { klipy: 'KK', giphy: '' } });
    await gifs.resolve([giphy('a')]);
    net.online = false;
    await gifs.resolve([klipy('1')]);
    expect(calls).toEqual([]);
    net.online = true;
    expect(await gifs.find(klipy('1'))).toMatchObject({ id: '1' });
  });
});

describe('find', () => {
  it('looks a clip up', async () => {
    const { gifs } = setUp();
    expect(await gifs.find(klipy(KLIPY_ID))).toStrictEqual(KLIPY_CLIP);
    expect(await gifs.find(giphy(GIPHY_ID))).toStrictEqual(GIPHY_CLIP);
  });

  it('gives null for an ID the provider does not have, and does not ask again', async () => {
    const { gifs, calls, net } = setUp();
    net.answer = (url) => recorded(url, ['2']);
    await gifs.resolve([klipy('1'), klipy('2')]);
    expect(await gifs.find(klipy('2'))).toBeNull();
    expect(await gifs.find(klipy('1'))).toMatchObject({ id: '1' });
    expect(calls).toHaveLength(1);
  });

  it.each(failures)('gives null after %s, and asks again the next time', async (_, answer) => {
    const { gifs, calls, net } = setUp();
    const { answer: good } = net;
    net.answer = answer;
    // The search reply of one failure would do as a lookup, so its status has to be what stops it.
    expect(await gifs.find(klipy(KLIPY_ID))).toBeNull();
    net.answer = good;
    expect(await gifs.find(klipy(KLIPY_ID))).toStrictEqual(KLIPY_CLIP);
    expect(calls).toHaveLength(2);
  });
});

describe('keep', () => {
  it('makes showing the clip free', async () => {
    const { gifs, calls } = setUp();
    gifs.keep(KLIPY_CLIP);
    expect(await gifs.find(klipy(KLIPY_ID))).toStrictEqual(KLIPY_CLIP);
    expect(calls).toEqual([]);
  });

  it('is not undone by a lookup on its way that comes back without the clip', async () => {
    const { gifs, net } = setUp();
    net.answer = (url) => recorded(url, [KLIPY_ID]);
    const release = holdAnswers(net);
    const looking = gifs.find(klipy(KLIPY_ID));
    gifs.keep(KLIPY_CLIP);
    release();
    expect(await looking).toStrictEqual(KLIPY_CLIP);
  });
});

describe('preload', () => {
  it('asks for the video of each known clip once', () => {
    const { gifs, calls, preloaded } = setUp();
    gifs.keep(KLIPY_CLIP);
    gifs.keep(GIPHY_CLIP);
    gifs.preload([klipy(KLIPY_ID), klipy('1'), klipy(KLIPY_ID)]);
    gifs.preload([klipy(KLIPY_ID), giphy(GIPHY_ID)]);
    expect(preloaded).toEqual([KLIPY_CLIP.video, GIPHY_CLIP.video]);
    expect(calls).toEqual([]);
  });

  it('skips a clip that is gone', async () => {
    const { gifs, preloaded, net } = setUp();
    net.answer = (url) => recorded(url, ['1']);
    await gifs.resolve([klipy('1')]);
    gifs.preload([klipy('1')]);
    expect(preloaded).toEqual([]);
  });

  it('keeps a throwing preload to itself and carries on', () => {
    const asked: string[] = [];
    const { gifs } = setUp({
      preload: (url) => {
        asked.push(url);
        throw new Error('broken');
      },
    });
    gifs.keep(KLIPY_CLIP);
    gifs.keep(GIPHY_CLIP);
    expect(() => gifs.preload([klipy(KLIPY_ID), giphy(GIPHY_ID)])).not.toThrow();
    expect(asked).toEqual([KLIPY_CLIP.video, GIPHY_CLIP.video]);
  });
});
