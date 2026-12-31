import { describe, expect, it } from 'vitest';
import commons from '../core/media/fixtures/commons.json';
import searchEn from '../core/media/fixtures/search-en.json';
import searchId from '../core/media/fixtures/search-id.json';
import type { Candidate } from '../core/media/wiki';
import { downloadPicture, findPictures, lookUpPictures, type WikiDeps } from './wiki';

const EMPTY = { batchcomplete: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** `count` pages and their files, all of them good. */
function many(count: number) {
  const names = Array.from({ length: count }, (_, i) => `Foto_${i}.jpg`);
  const good = commons.query.pages.find(({ title }) => title === 'File:Rendang Padang.jpg')?.imageinfo?.[0];
  const pages = names.map((pageimage, i) => ({
    title: `halaman ${i}`,
    index: i + 1,
    pageimage,
    thumbnail: { source: `https://upload.wikimedia.org/wikipedia/commons/thumb/${pageimage}` },
  }));
  const files = names.map((name) => ({
    title: `File:${name}`,
    imageinfo: [{ ...good, descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}` }],
  }));
  return { search: { query: { pages } }, files: { query: { pages: files } } };
}

/** Answers the requests with `answers`, in that order. */
function setUp(answers: (() => Response)[], online = true) {
  const left = [...answers];
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const deps: WikiDeps = {
    fetch: async (input, init) => {
      calls.push({ url: String(input), init });
      const answer = left.shift();
      if (!answer) throw new Error('one request too many');
      return answer();
    },
    online: () => online,
    toText: (html) => html.replace(/<[^>]*>/g, ''),
  };
  return { deps, calls, hosts: () => calls.map(({ url }) => new URL(url).host) };
}

const throwing = (): Response => {
  throw new TypeError('Failed to fetch');
};
const titlesOf = (result: Awaited<ReturnType<typeof findPictures>>) =>
  result.ok ? result.candidates.map(({ credit }) => credit.title) : result.reason;

const [ID, EN, COMMONS] = ['id.wikipedia.org', 'en.wikipedia.org', 'commons.wikimedia.org'];

describe('findPictures', () => {
  it('asks one wiki after the other, each with its files, and shows a shared file once', async () => {
    const { deps, calls, hosts } = setUp([() => json(searchId), () => json(commons), () => json(searchEn), () => json(commons)]);
    expect(titlesOf(await findPictures('rendang', deps))).toEqual(['Rendang Padang', 'Rendang ayam', 'Nasi Padang']);
    expect(hosts()).toEqual([ID, COMMONS, EN, COMMONS]);
    for (const { init } of calls) expect(init).toStrictEqual({ credentials: 'omit', redirect: 'error' });
  });
  it('sends the typed query to both wikis, and the files each one found to Commons', async () => {
    const { deps, calls } = setUp([() => json(searchId), () => json(commons), () => json(searchEn), () => json(commons)]);
    await findPictures('sate & lontong', deps);
    const sent = calls.map(({ url }) => new URL(url).searchParams);
    expect(sent.map((params) => params.get('gsrsearch'))).toEqual(['sate & lontong', null, 'sate & lontong', null]);
    expect(sent.map((params) => params.get('titles'))).toEqual([
      null,
      'File:Rendang_Padang.jpg|File:Rendang_ayam.jpg',
      null,
      'File:Rendang_Padang.jpg|File:Nasi_Padang.png',
    ]);
  });
  it('leaves the second wiki alone once there are enough', async () => {
    const { search, files } = many(4);
    const { deps, hosts } = setUp([() => json(search), () => json(files)]);
    expect(titlesOf(await findPictures('x', deps))).toHaveLength(4);
    expect(hosts()).toEqual([ID, COMMONS]);
  });
  it('gives at most six', async () => {
    const { search, files } = many(9);
    const { deps } = setUp([() => json(search), () => json(files)]);
    expect(titlesOf(await findPictures('x', deps))).toHaveLength(6);
  });
  it('shows a file that two pages of one wiki share once', async () => {
    const { search, files } = many(4);
    const pages = search.query.pages.map((page) => ({ ...page, pageimage: 'Foto_0.jpg' }));
    const { deps } = setUp([() => json({ query: { pages } }), () => json(files), () => json(EMPTY)]);
    expect(titlesOf(await findPictures('x', deps))).toHaveLength(1);
  });
  it('does not ask Commons about a search without pages', async () => {
    const { deps, hosts } = setUp([() => json(EMPTY), () => json(EMPTY)]);
    expect(await findPictures('x', deps)).toStrictEqual({ ok: true, candidates: [] });
    expect(hosts()).toEqual([ID, EN]);
  });
  it('makes no request while offline', async () => {
    const { deps, calls } = setUp([], false);
    expect(await findPictures('x', deps)).toStrictEqual({ ok: false, reason: 'offline' });
    expect(calls).toEqual([]);
  });

  const failures: [string, () => Response, string][] = [
    ['a 429', () => json({}, 429), 'limit'],
    ['a 500', () => json({}, 500), 'failed'],
    ['a request that fails', throwing, 'failed'],
    ['a reply that is not JSON', () => new Response('<!doctype html>'), 'failed'],
    ['an error in place of a result', () => json({ error: { code: 'internal_api_error' } }), 'failed'],
  ];
  it.each(failures)('says why it has nothing after %s', async (_, answer, reason) => {
    for (const before of [[], [() => json(searchId)], [() => json(EMPTY)]]) {
      const { deps, calls } = setUp([...before, answer]);
      expect(await findPictures('x', deps)).toStrictEqual({ ok: false, reason });
      expect(calls).toHaveLength(before.length + 1);
    }
  });
  it.each(failures)('gives what the first wiki had after %s', async (_, answer) => {
    for (const before of [[], [() => json(searchEn)]]) {
      const { deps } = setUp([() => json(searchId), () => json(commons), ...before, answer]);
      expect(titlesOf(await findPictures('x', deps))).toEqual(['Rendang Padang', 'Rendang ayam']);
    }
  });
});

describe('a request that is sent elsewhere', () => {
  /** As the browser does it: the other address answers, unless the request forbids that. */
  function redirecting(answer: () => Response): WikiDeps {
    const { deps } = setUp([]);
    return {
      ...deps,
      fetch: async (_, init) => {
        if (init?.redirect === 'error') throw new TypeError('Failed to fetch');
        return answer();
      },
    };
  }

  it('counts as failed', async () => {
    expect(await findPictures('x', redirecting(() => json(searchId)))).toStrictEqual({ ok: false, reason: 'failed' });
    expect(await lookUpPictures(['Rendang Padang.jpg'], redirecting(() => json(commons)))).toStrictEqual(new Map());
    const [candidate] = [...(await lookUpPictures(['Rendang Padang.jpg'], setUp([() => json(commons)]).deps)).values()];
    const image = () => new Response('abc', { headers: { 'content-type': 'image/jpeg' } });
    expect(await downloadPicture(candidate, redirecting(image))).toBeNull();
  });
});

describe('lookUpPictures', () => {
  it('gives the files that pass the filter, by the name asked with', async () => {
    const { deps, calls, hosts } = setUp([() => json(commons)]);
    const found = await lookUpPictures(['Rendang Padang.jpg', 'Lisensi lama.jpg'], deps);
    expect([...found.keys()]).toEqual(['Rendang Padang.jpg']);
    const picture = found.get('Rendang Padang.jpg');
    expect(new URL(picture?.download ?? '').host).toBe('thumb.wikimedia.org');
    expect(picture?.credit).toMatchObject({
      license: 'CC BY-SA 4.0',
      source: 'https://commons.wikimedia.org/wiki/File:Rendang_Padang.jpg',
    });
    expect(hosts()).toEqual([COMMONS]);
    expect(new URL(calls[0]?.url ?? '').searchParams.get('titles')).toBe('File:Rendang Padang.jpg|File:Lisensi lama.jpg');
    expect(calls[0]?.init).toStrictEqual({ credentials: 'omit', redirect: 'error' });
  });
  it('asks for fifty files at a time, in order, and goes on after a request that fails', async () => {
    const { files } = many(120);
    const pages = files.query.pages;
    const names = pages.map(({ title }) => title.slice('File:'.length).replace('_', ' '));
    const some = (from: number, to: number) => () => json({ query: { pages: pages.slice(from, to) } });
    const { deps, calls } = setUp([some(0, 50), () => json({}, 500), some(100, 120)]);
    const found = await lookUpPictures(names, deps);
    const asked = calls.map(({ url }) => new URL(url).searchParams.get('titles')?.split('|'));
    const titles = names.map((name) => `File:${name}`);
    expect(asked).toEqual([titles.slice(0, 50), titles.slice(50, 100), titles.slice(100)]);
    expect([...found.keys()]).toEqual([...names.slice(0, 50), ...names.slice(100)]);
  });
  it('leaves out a file that the reply answers under another title', async () => {
    const page = commons.query.pages.find(({ title }) => title === 'File:Rendang Padang.jpg');
    const normalized = [{ fromencoded: false, from: 'File:rendang Padang.jpg', to: 'File:Rendang Padang.jpg' }];
    const { deps, calls } = setUp([() => json({ query: { normalized, pages: [page] } })]);
    expect(await lookUpPictures(['rendang Padang.jpg'], deps)).toStrictEqual(new Map());
    expect(calls).toHaveLength(1);
  });
  it('sends nothing while offline', async () => {
    const { deps, calls } = setUp([], false);
    expect(await lookUpPictures(['Rendang Padang.jpg'], deps)).toStrictEqual(new Map());
    expect(calls).toEqual([]);
  });
});

describe('downloadPicture', () => {
  const candidate: Candidate = {
    title: 'Rendang',
    thumb: 'https://upload.wikimedia.org/small.jpg',
    download: 'https://upload.wikimedia.org/large.jpg',
    credit: { title: 'Rendang', author: '', license: 'CC0', source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg' },
    sha1: '',
    restrictions: '',
  };
  const reply = (type: string, status = 200) => () => new Response('abc', { status, headers: { 'content-type': type } });

  it('gives the bytes of an image', async () => {
    const { deps, calls } = setUp([reply('image/jpeg')]);
    const blob = await downloadPicture(candidate, deps);
    expect(await blob?.text()).toBe('abc');
    expect(calls).toStrictEqual([{ url: candidate.download, init: { credentials: 'omit', redirect: 'error' } }]);
  });
  it.each([
    ['a page', reply('text/html')],
    ['a 404', reply('image/jpeg', 404)],
    ['a request that fails', throwing],
  ])('gives null for %s', async (_, answer) => {
    expect(await downloadPicture(candidate, setUp([answer]).deps)).toBeNull();
  });
});
