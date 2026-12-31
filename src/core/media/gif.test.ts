import { describe, expect, it } from 'vitest';
import type { GifProvider } from '../deck/types';
import { deepFreeze } from '../test-support';
import giphyByIds from './fixtures/giphy-by-ids.json';
import giphySearch from './fixtures/giphy-search.json';
import klipyItems from './fixtures/klipy-items.json';
import klipySearch from './fixtures/klipy-search.json';
import {
  GIF_LOOKUP_MAX,
  GIF_PAGE,
  GIF_PROVIDERS,
  GIF_QUERY_MAX,
  gifKey,
  gifLookupUrl,
  gifSearchUrl,
  isGifId,
  isGifMediaUrl,
  parseGifLookup,
  parseGifSearch,
} from './gif';

deepFreeze(klipySearch);
deepFreeze(klipyItems);
deepFreeze(giphySearch);
deepFreeze(giphyByIds);

const KLIPY_DIR = 'https://static.klipy.com/ii/935d7ab9d8c6202580a668421940ec81/ac/46';
const KLIPY_FIRST = {
  provider: 'klipy',
  id: '3891409803962142',
  title: 'Orange Cat Screaming Loudly',
  by: '',
  width: 320,
  height: 310,
  video: `${KLIPY_DIR}/3GPrw5gY.mp4`,
  image: `${KLIPY_DIR}/AQoDQ678.webp`,
  still: `${KLIPY_DIR}/WFn6z1T5.jpg`,
  preview: `${KLIPY_DIR}/L445glOu.webp`,
};

const GIPHY_DIR = 'https://media2.giphy.com/media/v1.TOKEN/VkpfO6W4D7yB7vSjXy';
const GIPHY_FIRST = {
  provider: 'giphy',
  id: 'VkpfO6W4D7yB7vSjXy',
  title: 'Cat No GIF',
  by: 'buxxi',
  width: 200,
  height: 200,
  video: `${GIPHY_DIR}/200.mp4`,
  image: `${GIPHY_DIR}/200.webp`,
  still: `${GIPHY_DIR}/200_s.gif`,
  preview: `${GIPHY_DIR}/200_d.webp`,
};

it('has the documented limits', () => {
  expect(GIF_PROVIDERS).toEqual(['klipy', 'giphy']);
  expect([GIF_PAGE, GIF_QUERY_MAX, GIF_LOOKUP_MAX]).toEqual([12, 50, 50]);
});

describe('the recorded replies', () => {
  it('reads a KLIPY search', () => {
    const found = parseGifSearch('klipy', klipySearch);
    expect(found?.more).toBe(true);
    expect(found?.clips.map((clip) => clip.id)).toEqual(['3891409803962142', '8086702863989470', '8679151651012575']);
    expect(found?.clips[0]).toStrictEqual(KLIPY_FIRST);
  });
  it('reads a KLIPY lookup', () => {
    expect(parseGifLookup('klipy', klipyItems)).toStrictEqual([KLIPY_FIRST]);
  });
  it('reads a GIPHY search', () => {
    const found = parseGifSearch('giphy', giphySearch);
    expect(found?.more).toBe(true);
    expect(found?.clips.map((clip) => clip.id)).toEqual(['VkpfO6W4D7yB7vSjXy', 'UuzwffmvtBNGjYyEUe', 'femlQZeqmTHWArJljK']);
    expect(found?.clips[0]).toStrictEqual(GIPHY_FIRST);
    expect(found?.clips[2]).toMatchObject({ width: 112, height: 200, by: 'Marcs' });
  });
  it('reads a GIPHY lookup', () => {
    expect(parseGifLookup('giphy', giphyByIds)).toStrictEqual([GIPHY_FIRST]);
  });
});

describe('the addresses of requests', () => {
  // 60 code points, of which the last is two UTF-16 units wide at the cut.
  const long = `kucing & ${'a'.repeat(40)}\u{1F600}${'b'.repeat(10)}`;
  const sent = `kucing+%26+${'a'.repeat(40)}%F0%9F%98%80`;

  it('searches KLIPY', () => {
    expect([...long]).toHaveLength(60);
    expect(gifSearchUrl('klipy', 'K', long, 2)).toBe(
      `https://api.klipy.com/api/v1/K/gifs/search?q=${sent}&page=2&per_page=12&locale=id_ID&content_filter=off`,
    );
  });
  it('searches GIPHY', () => {
    expect(gifSearchUrl('giphy', 'K', long, 3)).toBe(
      `https://api.giphy.com/v1/gifs/search?api_key=K&q=${sent}&limit=12&offset=24&lang=id`,
    );
  });
  it('normalizes the query first', () => {
    expect(gifSearchUrl('giphy', 'K', '  kucing \n lucu\u200B ', 1)).toContain('&q=kucing+lucu&limit=12&offset=0&');
  });
  it.each(['klipy', 'giphy'] as const)('asks %s the same for the same words with capitals', (provider) => {
    expect(gifSearchUrl(provider, 'K', 'Kucing LUCU', 1)).toBe(gifSearchUrl(provider, 'K', 'kucing lucu', 1));
  });
  it('keeps a key inside its part of the address', () => {
    expect(gifSearchUrl('klipy', 'a/b?c', 'x', 1)).toContain('/api/v1/a%2Fb%3Fc/gifs/search?');
    expect(gifLookupUrl('klipy', 'a/b?c', ['1'])).toBe('https://api.klipy.com/api/v1/a%2Fb%3Fc/gifs/items?ids=1');
    expect(gifLookupUrl('giphy', 'a&b', ['x'])).toBe('https://api.giphy.com/v1/gifs?api_key=a%26b&ids=x');
  });
  it('looks up the IDs that can be ones', () => {
    expect(gifLookupUrl('klipy', 'K', ['1', 'x', '0', '22', '', '333'])).toBe(
      'https://api.klipy.com/api/v1/K/gifs/items?ids=1,22,333',
    );
    expect(gifLookupUrl('giphy', 'K', ['a', 'b-c', 'd&e=f', 'G1'])).toBe(
      'https://api.giphy.com/v1/gifs?api_key=K&ids=a,G1',
    );
  });
  it('looks up at most the maximum number of IDs, not counting bad ones', () => {
    const ids = Array.from({ length: GIF_LOOKUP_MAX + 3 }, (_, i) => `${i + 1}`);
    const url = gifLookupUrl('klipy', 'K', Object.freeze(['bad', ...ids]));
    expect(new URL(url).searchParams.get('ids')?.split(',')).toEqual(ids.slice(0, 50));
  });
});

it('names a GIF by its provider and ID', () => {
  expect(gifKey({ provider: 'klipy', id: '12' })).toBe('klipy:12');
});

describe('IDs', () => {
  it.each<[GifProvider, unknown, boolean]>([
    ['klipy', '3891409803962142', true],
    ['klipy', '1'.repeat(16), true],
    ['klipy', '', false],
    ['klipy', '0', false],
    ['klipy', '12a', false],
    ['klipy', '1'.repeat(17), false],
    ['klipy', 12, false],
    ['giphy', 'VkpfO6W4D7yB7vSjXy', true],
    ['giphy', 'a'.repeat(40), true],
    ['giphy', '', false],
    ['giphy', 'a-b', false],
    ['giphy', 'a'.repeat(41), false],
    ['giphy', null, false],
  ])('%s %j: %s', (provider, id, expected) => {
    expect(isGifId(provider, id)).toBe(expected);
  });
});

describe('media addresses', () => {
  const klipy = ['static.klipy.com', 'static1.klipy.com', 'static2.klipy.com'];
  const giphy = ['media', 'media0', 'media1', 'media2', 'media3', 'media4', 'i'].map((name) => `${name}.giphy.com`);

  it.each<[GifProvider, string[]]>([
    ['klipy', klipy],
    ['giphy', giphy],
  ])('accepts the hosts of %s', (provider, hosts) => {
    for (const host of hosts) expect(isGifMediaUrl(provider, `https://${host}/a/b.mp4?c=d`)).toBe(true);
  });
  it.each<[GifProvider, unknown]>([
    ['klipy', 'https://example.com/x.mp4'],
    ['klipy', 'http://static.klipy.com/x.mp4'],
    ['klipy', 'javascript:alert(1)'],
    ['klipy', 'https://static.klipy.com.evil.example/x.mp4'],
    ['klipy', 'https://user@static.klipy.com/x.mp4'],
    ['klipy', 'https://:secret@static.klipy.com/x.mp4'],
    ['klipy', 'https://static.klipy.com:8443/x.mp4'],
    ['klipy', 'https://api.klipy.com/x.mp4'],
    ['klipy', 'https://media.giphy.com/x.mp4'],
    ['giphy', 'https://static.klipy.com/x.mp4'],
    ['giphy', 'https://media5.giphy.com/x.mp4'],
    ['giphy', 'https://giphy.com/x.mp4'],
    // A page reads these as addresses of its own.
    ['klipy', 'https:static.klipy.com/x.mp4'],
    ['klipy', 'https:/static.klipy.com/x.mp4'],
    ['klipy', 'https:\\static.klipy.com/x.mp4'],
    ['giphy', 'https:media.giphy.com/x.mp4'],
    ['giphy', 'https:/media.giphy.com/x.mp4'],
    ['giphy', 'https:\\media.giphy.com/x.mp4'],
    ['klipy', '/x.mp4'],
    ['klipy', ''],
    ['klipy', null],
    ['klipy', ['https://static.klipy.com/x.mp4']],
  ])('refuses for %s: %j', (provider, url) => {
    expect(isGifMediaUrl(provider, url)).toBe(false);
  });
});

const at = (name: string) => `https://static.klipy.com/${name}`;
const rendition = (name: string, width: unknown = 10, height: unknown = 20) => ({ url: at(name), width, height });
const klipyItem = (id: unknown, over: Record<string, unknown> = {}) => ({
  id,
  type: 'gif',
  title: `t${id}`,
  file: { md: { mp4: rendition(`${id}.mp4`), jpg: rendition(`${id}.jpg`) } },
  ...over,
});
const klipyReply = (items: unknown, hasNext: unknown = false) => ({ result: true, data: { data: items, has_next: hasNext } });
const klipyClips = (...items: unknown[]) => parseGifLookup('klipy', klipyReply(items)) ?? [];

const giphyAt = (name: string) => `https://media.giphy.com/${name}`;
const giphyItem = (id: string, images: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  id,
  type: 'gif',
  images: {
    fixed_height: { mp4: giphyAt('fh.mp4'), width: '10', height: '20' },
    fixed_height_still: { url: giphyAt('still.gif') },
    ...images,
  },
  ...over,
});
const giphyReply = (items: unknown, pagination: unknown = {}) => ({ meta: { status: 200 }, data: items, pagination });
const giphyClips = (...items: unknown[]) => parseGifLookup('giphy', giphyReply(items)) ?? [];

describe('a reply that is not a successful one', () => {
  it.each<[GifProvider, unknown]>([
    ['klipy', null],
    ['klipy', 'x'],
    ['klipy', 7],
    ['klipy', []],
    ['klipy', {}],
    ['klipy', { result: false }],
    ['klipy', { result: 'true', data: { data: [] } }],
    ['klipy', giphySearch],
    ['giphy', null],
    ['giphy', 'x'],
    ['giphy', {}],
    ['giphy', { meta: null }],
    ['giphy', { meta: { status: 429 }, data: [] }],
    ['giphy', klipySearch],
  ])('gives null for %s: %j', (provider, reply) => {
    expect(parseGifSearch(provider, reply)).toBeNull();
    expect(parseGifLookup(provider, reply)).toBeNull();
  });
});

describe('the status of a reply', () => {
  // As recorded, for a lookup of IDs that GIPHY does not have.
  const NOT_FOUND = { data: [], meta: { status: 404, msg: 'Not Found', response_id: 'x' } };

  it('is a success at GIPHY when it is a 404 that says none of the IDs is there', () => {
    expect(parseGifLookup('giphy', NOT_FOUND, 404)).toEqual([]);
  });

  it.each<[string, unknown, number]>([
    ['that has data', { ...NOT_FOUND, data: giphyByIds.data }, 404],
    ['without a list', { meta: NOT_FOUND.meta }, 404],
    ['whose body has another status', { ...NOT_FOUND, meta: { status: 200 } }, 404],
    ['without a body to read', null, 404],
    ['of another shape', { message: 'Not Found' }, 404],
    ['only in the body, under a status of 200', NOT_FOUND, 200],
    ['only in the body, under a status of 500', NOT_FOUND, 500],
  ])('is a failure for a 404 %s', (_, reply, status) => {
    expect(parseGifLookup('giphy', reply, status)).toBeNull();
  });

  it('is a failure for that same 404 from KLIPY, and for a search', () => {
    expect(parseGifLookup('klipy', NOT_FOUND, 404)).toBeNull();
    expect(parseGifSearch('klipy', NOT_FOUND, 404)).toBeNull();
    expect(parseGifSearch('giphy', NOT_FOUND, 404)).toBeNull();
  });

  it.each([404, 429, 500])('is a failure for a good reply under a status of %i', (status) => {
    expect(parseGifLookup('klipy', klipyItems, status)).toBeNull();
    expect(parseGifLookup('giphy', giphyByIds, status)).toBeNull();
    expect(parseGifSearch('klipy', klipySearch, status)).toBeNull();
    expect(parseGifSearch('giphy', giphySearch, status)).toBeNull();
  });
});

describe('a successful reply with odd contents', () => {
  it('has no clips when there is no list', () => {
    for (const reply of [{ result: true }, { result: true, data: null }, klipyReply('x')]) {
      expect(parseGifSearch('klipy', reply)).toEqual({ clips: [], more: false });
    }
    expect(parseGifSearch('giphy', { meta: { status: 200 } })).toEqual({ clips: [], more: false });
  });
  it('leaves out what cannot be shown and keeps the rest in order', () => {
    const clips = klipyClips(
      klipyItem(1),
      null,
      'x',
      { type: 'ad', content: '<script>alert(1)</script>', width: 320, height: 50 },
      klipyItem(2, { type: 'ad' }),
      klipyItem(3, { file: { md: { mp4: { ...rendition('3.mp4'), url: 'https://evil.example/3.mp4' }, jpg: rendition('3.jpg') } } }),
      klipyItem(2 ** 60),
      klipyItem(-4),
      klipyItem(1.5),
      klipyItem(undefined),
      klipyItem(5, { file: null }),
      klipyItem(6, { file: { md: { mp4: rendition('6.mp4') } } }),
      klipyItem(7, { file: { md: { mp4: rendition('7.mp4', 0), jpg: rendition('7.jpg') } } }),
      klipyItem(8, { file: { md: { mp4: rendition('8.mp4', 10, '20'), jpg: rendition('8.jpg') } } }),
      klipyItem('9'),
    );
    expect(clips.map((clip) => clip.id)).toEqual(['1', '9']);
  });
  it('keeps one clip per ID, the first that can be shown', () => {
    const clips = klipyClips(
      klipyItem(1, { file: {} }),
      klipyItem(1, { title: 'kedua' }),
      klipyItem(2),
      klipyItem('1', { title: 'ketiga' }),
    );
    expect(clips.map((clip) => [clip.id, clip.title])).toEqual([['1', 'kedua'], ['2', 't2']]);
  });
  it('keeps texts as text, on one line and cut by code points', () => {
    const markup = '<img src=x onerror=alert(1)>';
    const [long, odd, blank] = klipyClips(
      klipyItem(1, { title: `${markup}\n${'\u{1F600}'.repeat(100)}` }),
      klipyItem(2, { title: 7 }),
      klipyItem(3, { title: ' \u200D ' }),
    );
    expect(long.title).toBe(`${markup} ${'\u{1F600}'.repeat(100 - markup.length - 1)}`);
    expect([...long.title]).toHaveLength(100);
    expect([odd.title, blank.title]).toEqual(['', '']);
  });
});

describe('KLIPY renditions', () => {
  const only = (file: Record<string, unknown>) => klipyClips(klipyItem(1, { file }))[0];
  const bad = { url: 'https://evil.example/x', width: 10, height: 20 };

  it('takes the next one when the first is missing or elsewhere', () => {
    expect(only({ md: { mp4: bad }, hd: { mp4: rendition('hd.mp4', 30, 40) }, sm: { jpg: rendition('sm.jpg') } })).toMatchObject({
      video: at('hd.mp4'),
      width: 30,
      height: 40,
      still: at('sm.jpg'),
    });
    expect(
      only({
        md: { jpg: bad, webp: bad },
        sm: { mp4: rendition('sm.mp4'), jpg: rendition('sm.jpg'), webp: rendition('sm.webp') },
      }),
    ).toMatchObject({ video: at('sm.mp4'), still: at('sm.jpg'), image: at('sm.webp'), preview: at('sm.webp') });
    expect(only({ md: { mp4: rendition('a.mp4'), jpg: rendition('a.jpg') }, xs: { webp: rendition('xs.webp') } })).toMatchObject({
      image: at('a.jpg'),
      preview: at('xs.webp'),
    });
  });
  it('uses the still where there is no moving picture', () => {
    expect(only({ md: { mp4: rendition('a.mp4'), jpg: rendition('a.jpg') } })).toMatchObject({
      image: at('a.jpg'),
      preview: at('a.jpg'),
    });
  });
});

describe('GIPHY items', () => {
  it('takes the original video and its size when the small one cannot be used', () => {
    const original = { mp4: giphyAt('o.mp4'), width: '30', height: '40' };
    for (const fixed_height of [undefined, { mp4: 'https://evil.example/a.mp4', width: '10', height: '20' }]) {
      expect(giphyClips(giphyItem('a', { fixed_height, original }))[0]).toMatchObject({
        video: giphyAt('o.mp4'),
        width: 30,
        height: 40,
        image: giphyAt('still.gif'),
      });
    }
  });
  it('takes sizes only from digits, and at least 1', () => {
    const sized = (width: unknown) => giphyItem('a', { fixed_height: { mp4: giphyAt('a.mp4'), width, height: '20' } });
    for (const width of [10, '0', '', '1.5', '1e3', '-2', ' 3', '9'.repeat(30), undefined]) {
      expect(giphyClips(sized(width))).toEqual([]);
    }
  });
  it('leaves out what has no video, no still or is not a GIF', () => {
    const clips = giphyClips(
      giphyItem('a'),
      giphyItem('b', { fixed_height_still: {} }),
      giphyItem('c', { fixed_height: null }),
      giphyItem('d', {}, { type: 'sticker' }),
      giphyItem('e-e'),
      giphyItem('f', {}, { images: null }),
      giphyItem('g'),
    );
    expect(clips.map((clip) => clip.id)).toEqual(['a', 'g']);
  });
  it('falls back to the other preview, then to the still', () => {
    const preview_webp = { url: giphyAt('p.webp') };
    expect(giphyClips(giphyItem('a', { preview_webp }))[0].preview).toBe(giphyAt('p.webp'));
    expect(giphyClips(giphyItem('a'))[0].preview).toBe(giphyAt('still.gif'));
  });
  it('names the poster by the first of the names there is', () => {
    const by = (over: Record<string, unknown>) => giphyClips(giphyItem('a', {}, over))[0].by;
    const user = { display_name: 'Nama' };
    expect(by({ user, username: 'akun', source_tld: 'situs.id' })).toBe('Nama');
    expect(by({ user: { display_name: ' ' }, username: 'akun', source_tld: 'situs.id' })).toBe('akun');
    expect(by({ username: '', source_tld: 'situs.id' })).toBe('situs.id');
    expect(by({ user: null })).toBe('');
    expect([...by({ username: '\u{1F600}'.repeat(61) })]).toHaveLength(60);
  });
  it('says there is more only while the pages have not reached the total', () => {
    const more = (pagination: unknown) => parseGifSearch('giphy', giphyReply([], pagination))?.more;
    expect(more({ offset: 0, count: 12, total_count: 13 })).toBe(true);
    expect(more({ offset: 12, count: 1, total_count: 13 })).toBe(false);
    for (const junk of [undefined, {}, { offset: '0', count: '1', total_count: 9 }]) expect(more(junk)).toBe(false);
  });
  it('says there is no more after an empty page, whatever the total', () => {
    const reply = giphyReply([], { offset: 12, count: 0, total_count: 500 });
    expect(parseGifSearch('giphy', reply)).toEqual({ clips: [], more: false });
  });
});
