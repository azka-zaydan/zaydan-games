import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import commons from './fixtures/commons.json';
import searchId from './fixtures/search-id.json';
import { LICENSE_OK, WIKI_ADDRESS_MAX, WIKI_LOOKUP_MAX, WIKI_QUERY_MAX, fileHits, infoUrl, lookupChunks, parseInfo, parseSearch, searchUrl, type PageHit } from './wiki';

deepFreeze(searchId);
deepFreeze(commons);

const hit = (file: string, title = file): PageHit => ({ index: 1, title, description: '', file, thumb: `thumb of ${file}` });
/** Enough of a stand-in for these fixtures; the real one needs a page. */
const toText = (html: string) => html.replace(/<script>.*?<\/script>|<[^>]*>/g, ' ');
const paramsOf = (url: string) => Object.fromEntries(new URL(url).searchParams);
const JUNK = [null, undefined, 'x', 7, [], {}, { query: null }, { query: {} }, { query: { pages: 'x' } }, { query: { pages: [null, 'x', {}] } }];

/** Starts of addresses that only look like those of the image hosts. */
const ELSEWHERE = [
  'https://upload.wikimedia.org.example',
  'https://thumb.wikimedia.org.example',
  'https://evil-thumb.wikimedia.org',
  'https://commons.wikimedia.org',
  'http://upload.wikimedia.org',
  'http://thumb.wikimedia.org',
];

describe('searchUrl', () => {
  it.each(['id', 'en'] as const)('asks the %s wiki', (lang) => {
    const url = new URL(searchUrl(lang, '  rendang '));
    expect(url.origin + url.pathname).toBe(`https://${lang}.wikipedia.org/w/api.php`);
    expect(paramsOf(url.href)).toStrictEqual({
      action: 'query',
      format: 'json',
      formatversion: '2',
      origin: '*',
      generator: 'search',
      gsrsearch: 'rendang',
      gsrnamespace: '0',
      gsrlimit: '10',
      redirects: '1',
      prop: 'pageimages|pageprops|description',
      piprop: 'name|thumbnail',
      pithumbsize: '330',
      pilimit: '10',
      pilicense: 'free',
      ppprop: 'disambiguation',
    });
  });
  it('cuts a long query', () => {
    expect(WIKI_QUERY_MAX).toBe(300);
    expect(paramsOf(searchUrl('id', 'a'.repeat(400))).gsrsearch).toBe('a'.repeat(300));
  });
  it('encodes what means something in a URL or to the API', () => {
    const url = searchUrl('id', 'a|b&action=x');
    expect(url).toContain('gsrsearch=a%7Cb%26action%3Dx');
    expect(paramsOf(url)).toMatchObject({ gsrsearch: 'a|b&action=x', action: 'query' });
  });
});

describe('parseSearch', () => {
  it('keeps the pages with a usable picture, best match first', () => {
    expect(parseSearch(searchId)).toStrictEqual([
      {
        index: 1,
        title: 'Rendang',
        description: 'masakan daging khas Minangkabau',
        file: 'Rendang_Padang.jpg',
        thumb: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Rendang_Padang.jpg/330px-Rendang_Padang.jpg',
      },
      {
        index: 2,
        title: 'Rendang ayam',
        description: '',
        file: 'Rendang_ayam.jpg',
        thumb: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/22/Rendang_ayam.jpg/330px-Rendang_ayam.jpg',
      },
    ]);
  });
  const withThumb = (source: string) => ({
    query: { pages: [{ index: 1, title: 'Rendang', pageimage: 'R.jpg', thumbnail: { source } }] },
  });
  it.each(['https://upload.wikimedia.org', 'https://thumb.wikimedia.org'])('keeps a Commons picture on %s', (host) => {
    const thumb = `${host}/wikipedia/commons/thumb/1/11/R.jpg/330px-R.jpg`;
    expect(parseSearch(withThumb(thumb)).map((found) => found.thumb)).toEqual([thumb]);
  });
  it.each([
    ...ELSEWHERE.map((start) => `${start}/wikipedia/commons/thumb/1/11/R.jpg`),
    'https://thumb.wikimedia.org/wikipedia/id/thumb/1/11/R.jpg',
    'https://upload.wikimedia.org/wikipedia/id/thumb/1/11/R.jpg',
  ])('drops a picture at %s', (thumb) => {
    expect(parseSearch(withThumb(thumb))).toEqual([]);
  });
  it('gives nothing for junk', () => {
    for (const reply of JUNK) expect(parseSearch(reply)).toEqual([]);
  });
});

describe('infoUrl', () => {
  it('asks Commons for every file at once', () => {
    const url = new URL(infoUrl([hit('Rendang_Padang.jpg'), hit('A&B.png')]));
    expect(url.origin + url.pathname).toBe('https://commons.wikimedia.org/w/api.php');
    expect(paramsOf(url.href)).toStrictEqual({
      action: 'query',
      format: 'json',
      formatversion: '2',
      origin: '*',
      titles: 'File:Rendang_Padang.jpg|File:A&B.png',
      prop: 'imageinfo',
      iiprop: 'url|size|mime|sha1|extmetadata',
      iiurlwidth: '960',
      iiextmetadatalanguage: 'en',
      iiextmetadatafilter:
        'Artist|Attribution|AttributionRequired|LicenseShortName|LicenseUrl|NonFree|DeletionReason|Restrictions',
    });
  });
});

describe('fileHits', () => {
  it('stands each file for a page without texts, in the order given', () => {
    expect(WIKI_LOOKUP_MAX).toBe(50);
    expect(fileHits(Object.freeze(['Rendang Padang.jpg', 'Nasi Padang.png']))).toStrictEqual([
      { index: 0, title: '', description: '', file: 'Rendang Padang.jpg', thumb: '' },
      { index: 1, title: '', description: '', file: 'Nasi Padang.png', thumb: '' },
    ]);
  });
  it('gives hits that Commons can be asked about and its reply read with', () => {
    const hits = fileHits(['Rendang Padang.jpg', 'Lisensi lama.jpg']);
    expect(paramsOf(infoUrl(hits)).titles).toBe('File:Rendang Padang.jpg|File:Lisensi lama.jpg');
    expect(parseInfo(commons, hits, toText).map(({ credit }) => credit.title)).toEqual(['Rendang Padang']);
  });
});

describe('lookupChunks', () => {
  const addressOf = (files: readonly string[]) => infoUrl(fileHits(files)).length;
  /** 240 bytes of a three-byte letter, told apart by a number. */
  const long = (i: number) => `${'\u0E01'.repeat(77)}${String(i).padStart(5, '0')}.jpg`;

  it('puts at most fifty files in a request', () => {
    const files = Object.freeze(Array.from({ length: 120 }, (_, i) => `Foto ${i}.jpg`));
    const chunks = lookupChunks(files);
    expect(chunks.map(({ length }) => length)).toEqual([50, 50, 20]);
    expect(chunks.flat()).toEqual(files);
  });
  it('closes a request before its address gets too long', () => {
    expect(WIKI_ADDRESS_MAX).toBe(7000);
    const files = Array.from({ length: 50 }, (_, i) => long(i));
    expect(new TextEncoder().encode(long(0))).toHaveLength(240);
    const chunks = lookupChunks(files);
    expect(chunks.flat()).toEqual(files);
    for (const [i, chunk] of chunks.entries()) {
      expect(addressOf(chunk)).toBeLessThanOrEqual(WIKI_ADDRESS_MAX);
      // Full: the next file would not have fitted.
      const next = chunks[i + 1]?.[0];
      if (next !== undefined) expect(addressOf([...chunk, next])).toBeGreaterThan(WIKI_ADDRESS_MAX);
    }
  });
  it('sends a file that is too long by itself alone', () => {
    const huge = `${'a'.repeat(WIKI_ADDRESS_MAX)}.jpg`;
    expect(lookupChunks(['A.jpg', huge, 'B.jpg'])).toEqual([['A.jpg'], [huge], ['B.jpg']]);
    expect(lookupChunks([huge])).toEqual([[huge]]);
  });
  it('makes no request for no files', () => {
    expect(lookupChunks([])).toEqual([]);
  });
});

describe('LICENSE_OK', () => {
  it.each([
    'CC0',
    'CC0 1.0',
    'Public domain',
    'CC BY 2.0',
    'CC BY-SA 4.0',
    'cc by-sa 3.0 nl',
    'CC BY-SA 2.0 de',
    'CC BY 3.0 igo',
    'CC BY 3.0 ncx',
  ])('takes %s', (name) => {
    expect(LICENSE_OK.test(name)).toBe(true);
  });
  it.each([
    'GFDL',
    'CC BY-NC 2.0',
    'CC BY-NC 4.0',
    'CC BY-ND 4.0',
    'CC BY-NC-SA 4.0',
    'CC BY',
    'CC BY 2.0 anything else here',
    'CC BY 2.0 de at',
    'CC BY 2.0 NC',
    'CC BY 2.0 ND',
    'CC BY-SA 2.0 nc',
    'CC BY-SA 2.0 nd',
    'CC BY-SA 4.0,3.0',
    'CC0 2.0',
    'Public domain in the US only',
    'Fair use',
    '',
  ])('refuses %j', (name) => {
    expect(LICENSE_OK.test(name)).toBe(false);
  });
});

describe('parseInfo', () => {
  const read = (...files: string[]) => parseInfo(commons, files.map((file) => hit(file)), toText);
  /** The good record with some of its values replaced; `undefined` takes one away. */
  const readWith = (info: Record<string, unknown>, meta: Record<string, unknown> = {}) => {
    const page = commons.query.pages.find(({ title }) => title === 'File:Rendang Padang.jpg');
    const good = page?.imageinfo?.[0];
    const values = Object.fromEntries(Object.entries(meta).map(([key, value]) => [key, { value }]));
    const imageinfo = [{ ...good, extmetadata: { ...good?.extmetadata, ...values }, ...info }];
    return parseInfo({ query: { pages: [{ title: page?.title, imageinfo }] } }, [hit('Rendang_Padang.jpg')], toText);
  };

  it('gives a good file with its credit, matched whether its name has underscores or spaces', () => {
    expect(parseInfo(commons, parseSearch(searchId).slice(0, 1), toText)).toStrictEqual([
      {
        title: 'Rendang',
        description: 'masakan daging khas Minangkabau',
        thumb: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Rendang_Padang.jpg/330px-Rendang_Padang.jpg',
        download:
          'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/Rendang_Padang.jpg/960px-Rendang_Padang.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
        credit: {
          title: 'Rendang Padang',
          author: 'Nama Studio',
          license: 'CC BY-SA 4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
          source: 'https://commons.wikimedia.org/wiki/File:Rendang_Padang.jpg',
        },
        sha1: 'a'.repeat(40),
        restrictions: 'trademarked',
      },
    ]);
    expect(read('Rendang Padang.jpg')).toHaveLength(1);
  });
  it('keeps the order of the hits', () => {
    expect(read('Nasi_Padang.png', 'Rendang_Padang.jpg').map(({ title }) => title)).toEqual(['Nasi_Padang.png', 'Rendang_Padang.jpg']);
  });
  it('keeps CC0 without an author', () => {
    const [found] = read('Rendang_ayam.jpg');
    expect(found?.credit).toStrictEqual({
      title: 'Rendang ayam',
      author: '',
      license: 'CC0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/deed.en',
      source: 'https://commons.wikimedia.org/wiki/File:Rendang_ayam.jpg',
    });
    expect(found?.restrictions).toBe('');
  });
  it('links to a Creative Commons licence over https, however the reply writes it', () => {
    const [found] = readWith({}, { LicenseUrl: 'http://creativecommons.org/licenses/by-sa/3.0/' });
    expect(found?.credit.licenseUrl).toBe('https://creativecommons.org/licenses/by-sa/3.0/');
  });
  it.each(['http://creativecommons.org.example/by', 'http://example.org/', 'http://example.org/?http://creativecommons.org/'])(
    'drops the licence link %s',
    (LicenseUrl) => {
      const [found] = readWith({}, { LicenseUrl });
      expect(found?.credit.license).toBe('CC BY-SA 4.0');
      expect(found?.credit).not.toHaveProperty('licenseUrl');
    },
  );
  it('names the attribution before the artist', () => {
    expect(read('Nasi_Padang.png')[0]?.credit.author).toBe('Dapur Contoh');
    expect(readWith({}, { Attribution: '<br> \u200B' })[0]?.credit.author).toBe('Nama Studio');
  });
  it.each([
    ['only under the GFDL', 'Lisensi_lama.jpg'],
    ['not free', 'Tidak_bebas.jpg'],
    ['about to be deleted', 'Mau_dihapus.jpg'],
    ['a TIFF', 'Pindaian.tif'],
    ['in need of an author it does not have', 'Tanpa_nama.jpg'],
    ['missing', 'Tidak_ada.jpg'],
    ['not in the reply', 'Entah.jpg'],
  ])('drops a file that is %s', (_, file) => {
    expect(read(file)).toEqual([]);
  });
  it.each<[string, Record<string, unknown>]>([
    ['no image to download', { thumburl: undefined }],
    ...ELSEWHERE.map((start): [string, Record<string, unknown>] => [`an image at ${start}`, { thumburl: `${start}/a.jpg` }]),
    ['a file page that is not https', { descriptionurl: 'javascript:alert(1)' }],
    ['a file page on another site', { descriptionurl: 'https://evil.example/wiki/File:Rendang_Padang.jpg' }],
    ['a file page on a host that only looks like Commons', { descriptionurl: 'https://commons.wikimedia.org.example/wiki/File:R.jpg' }],
    ['a page of Commons that is no wiki page', { descriptionurl: 'https://commons.wikimedia.org/w/index.php?title=File:R.jpg' }],
    ['no file page', { descriptionurl: undefined }],
    ['no metadata', { extmetadata: undefined }],
  ])('drops a file with %s', (_, info) => {
    expect(readWith({})).toHaveLength(1);
    expect(readWith(info)).toEqual([]);
  });
  it.each(['https://upload.wikimedia.org/a.jpg', 'https://thumb.wikimedia.org/a.jpg'])('keeps a file with an image at %s', (thumburl) => {
    expect(readWith({ thumburl })[0]?.download).toBe(thumburl);
  });
  it('takes a file that does not say whether it needs attribution as one that does', () => {
    expect(readWith({}, { AttributionRequired: undefined, Artist: '' })).toEqual([]);
    expect(readWith({}, { AttributionRequired: 'false', Artist: '' })).toHaveLength(1);
  });
  it('leaves an absent hash empty', () => {
    expect(readWith({ sha1: undefined })[0]?.sha1).toBe('');
  });
  it('gives nothing for junk', () => {
    for (const reply of JUNK) expect(parseInfo(reply, [hit('Rendang_Padang.jpg')], toText)).toEqual([]);
  });
});
