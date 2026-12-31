import { readFile } from 'node:fs/promises';
import { type BrowserContext, type Locator, type Page, type Request, type Route, expect } from '@playwright/test';
import { landscapeAngles } from '../../src/core/tilt/test-support';
import { DB_NAME, STORES } from '../../src/data/db';
import giphyByIds from './fixtures/giphy-by-ids.json' with { type: 'json' };
import giphySearch from './fixtures/giphy-search.json' with { type: 'json' };
import klipyItems from './fixtures/klipy-items.json' with { type: 'json' };
import klipySearch from './fixtures/klipy-search.json' with { type: 'json' };
import {
  KILAS,
  answerSwitch,
  boxOf,
  button,
  card,
  cardCount,
  deckBox,
  expectPhase,
  expectTotals,
  goOn,
  newCard,
  openNewDeck,
  openSettings,
  openSetup,
  passCountdown,
  passCover,
  reloadStored,
  settle,
  stage,
  stored,
  tapReady,
  test as base,
} from './play-support';

const TODAY = 'deck 1 Jan 2026'; // the name a new deck gets, by the clock of `openSetup`
const LIMIT = 'jatah pencarian GIF jam ini udah abis. coba lagi nanti.';
const FAILED = 'pencariannya gagal. coba lagi.';
const OFFLINE = 'lagi offline. cari GIF butuh internet.';
const NONE = 'gak nemu GIF buat kata itu. coba kata lain.';
const FIRST = { kind: 'gif', provider: 'klipy', id: '3891409803962142' }; // "Orange Cat Screaming Loudly"
const NAMES = ['pake GIF Orange Cat Screaming Loudly', 'pake GIF Bleh Cat', 'pake GIF Happy Cat'];
const GIPHY_FIRST = { kind: 'gif', provider: 'giphy', id: 'VkpfO6W4D7yB7vSjXy' }; // "Cat No GIF", posted by buxxi
const GIPHY_NAMES = ['pake GIF Cat No GIF', 'pake GIF Cat GIF', 'pake GIF Cat C GIF'];
const NAMES_AFTER = NAMES.map((name) => `${name} lagi`);

/** What stands in for KLIPY. The answers can be changed during a test. */
interface Klipy {
  searches: URL[]; // the requests so far, in order
  lookups: URL[];
  search: (route: Route, page: number) => Promise<void>;
  // 'asked': those of the recorded results that were asked for; 'any': the first of them under every ID asked for
  items: 'found' | 'nothing' | 'asked' | 'any' | 'error';
}

/** The same for GIPHY. */
interface Giphy {
  searches: URL[];
  lookups: URL[];
  search: (route: Route) => Promise<void>;
  items: typeof giphyByIds; // what a lookup is answered with
  gone: string[]; // a lookup of nothing but these is answered with GIPHY's 404
}

const withCors = (contentType: string) => ({ 'access-control-allow-origin': '*', 'content-type': contentType });
const reply = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, headers: withCors('application/json'), body: JSON.stringify(body) });

// The requests are counted and read, but never compared whole: a test that fails prints what it compared, and an address
// can hold a key.
const paramsOf = ({ searchParams }: URL) => ({
  ...Object.fromEntries(searchParams),
  ...(searchParams.has('api_key') ? { api_key: 'given' } : {}),
});

const file = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url));

/** The recorded page of results, and as the second and last one the same GIFs under other IDs and titles. */
function resultsOn(page: number) {
  if (page === 1) return klipySearch;
  const { data } = klipySearch;
  const items = data.data.map((item) => ({ ...item, id: item.id + 1, title: `${item.title} lagi` }));
  return { ...klipySearch, data: { ...data, data: items, current_page: page, has_next: false } };
}

const nothingFound = { ...klipySearch, data: { ...klipySearch.data, data: [], has_next: false } };

/** More GIFs than were recorded, each with addresses of its own. */
const MANY: typeof klipySearch.data.data = Array.from({ length: 8 }, (_, i) => ({
  ...JSON.parse(JSON.stringify(klipySearch.data.data[0]).replace(/\.(mp4|webp|jpg)"/g, `-${i}.$1"`)),
  id: 1000 + i,
}));

function answerItems(route: Route, items: Klipy['items'], ids: string): Promise<void> {
  if (items === 'found') return reply(route, klipyItems);
  if (items === 'error') return route.fulfill({ status: 500, headers: withCors('text/plain'), body: 'rusak' });
  if (items === 'any') {
    const [first] = klipySearch.data.data;
    return reply(route, { result: true, data: { data: ids.split(',').map((id) => ({ ...first, id: Number(id) })) } });
  }
  const asked = [...klipySearch.data.data, ...MANY].filter(({ id }) => items === 'asked' && ids.split(',').includes(`${id}`));
  return reply(route, { result: true, data: { data: asked } });
}

/** Answers for KLIPY and GIPHY whatever the key is. Any other request that leaves the site is a stray. */
async function answerProviders(context: BrowserContext, home: string, klipy: Klipy, giphy: Giphy, strays: string[]) {
  const [preview, still, clip] = await Promise.all([file('preview.webp'), file('still.jpg'), file('clip.mp4')]);
  await context.route(
    (url) => url.protocol.startsWith('http') && url.origin !== home,
    (route) => {
      const url = new URL(route.request().url());
      const { origin, pathname, searchParams } = url;
      if (origin === 'https://api.klipy.com') {
        if (/^\/api\/v1\/[^/]+\/gifs\/search$/.test(pathname)) {
          klipy.searches.push(url);
          return klipy.search(route, Number(searchParams.get('page')));
        }
        if (/^\/api\/v1\/[^/]+\/gifs\/items$/.test(pathname)) {
          klipy.lookups.push(url);
          return answerItems(route, klipy.items, searchParams.get('ids') ?? '');
        }
      }
      if (origin === 'https://static.klipy.com') {
        if (pathname.endsWith('.webp')) return route.fulfill({ headers: withCors('image/webp'), body: preview });
        if (pathname.endsWith('.jpg')) return route.fulfill({ headers: withCors('image/jpeg'), body: still });
        if (pathname.endsWith('.mp4')) return route.fulfill({ headers: withCors('video/mp4'), body: clip });
      }
      if (origin === 'https://api.giphy.com') {
        if (pathname === '/v1/gifs/search') {
          giphy.searches.push(url);
          return giphy.search(route);
        }
        if (pathname === '/v1/gifs') {
          giphy.lookups.push(url);
          const ids = searchParams.get('ids')?.split(',') ?? [];
          if (!ids.every((id) => giphy.gone.includes(id))) return reply(route, giphy.items);
          const body = { data: [], meta: { status: 404, msg: 'Not Found', response_id: 'x' } };
          return route.fulfill({ status: 404, headers: withCors('application/json'), body: JSON.stringify(body) });
        }
      }
      if (/^https:\/\/media[0-4]?\.giphy\.com$/.test(origin)) {
        if (pathname.endsWith('.webp')) return route.fulfill({ headers: withCors('image/webp'), body: preview });
        if (pathname.endsWith('_s.gif')) return route.fulfill({ headers: withCors('image/jpeg'), body: still });
        if (pathname.endsWith('.mp4')) return route.fulfill({ headers: withCors('video/mp4'), body: clip });
      }
      // Without the path, which can hold a key.
      strays.push(origin);
      return route.abort();
    },
  );
}

const test = base.extend<{ klipy: Klipy; giphy: Giphy }>({
  giphy: async ({}, use) => {
    await use({ searches: [], lookups: [], search: (route) => reply(route, giphySearch), items: giphyByIds, gone: [] });
  },
  // For every test, so that none is stopped for leaving it out.
  klipy: [
    async ({ context, baseURL, giphy, strays }, use) => {
      const klipy: Klipy = {
        searches: [],
        lookups: [],
        search: (route, page) => reply(route, resultsOn(page)),
        items: 'found',
      };
      await answerProviders(context, new URL(baseURL ?? '').origin, klipy, giphy, strays);
      await use(klipy);
    },
    { auto: true },
  ],
});

const draftForm = (page: Page) => page.getByRole('group', { name: 'kartu baru', exact: true });
const rowForm = (page: Page) => page.getByRole('group', { name: 'isi kartu', exact: true });
const row = (page: Page, text: string) => page.getByRole('listitem').filter({ hasText: text });
const inside = (part: Locator, name: string) => part.getByRole('button', { name, exact: true });
const query = (page: Page) => page.getByRole('textbox', { name: 'cari GIF buat kartu ini', exact: true });
const photoQuery = (page: Page) => page.getByRole('textbox', { name: 'kata pencarian', exact: true });
const picks = (page: Page) => page.getByRole('button', { name: /^pake GIF / });
const tab = (page: Page, name: 'KLIPY' | 'GIPHY') => page.getByRole('tab', { name, exact: true });
const mark = (page: Page) => page.getByRole('img', { name: 'Powered by GIPHY', exact: true });
const loading = (page: Page) => page.getByRole('status').filter({ hasText: 'lagi nyari' });
const markIn = (part: Locator) => part.getByRole('img', { name: 'Powered by GIPHY', exact: true });
const klipyIn = (part: Locator) => part.getByText('KLIPY', { exact: true });
/** The still of a card in the editor, which is not the mark of GIPHY. */
const thumbnail = (part: Locator) => part.locator('img[alt=""]');
const badge = (part: Locator) => part.getByText('GIF', { exact: true });

async function expectPicks(page: Page, names: readonly string[]) {
  await expect(picks(page)).toHaveCount(names.length);
  expect(await picks(page).evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))).toEqual(names);
}

async function expectDrawn(image: Locator) {
  await expect(image).toHaveCount(1);
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0))).toBeGreaterThan(0);
}

// The search with `text` typed in both the card and the query.
async function openSearch(page: Page, text = 'kucing') {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill(text);
  await button(page, 'cari GIF').click();
  await expect(query(page)).toBeFocused();
  await query(page).fill(text);
}

async function find(page: Page) {
  await openSearch(page);
  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
}

// The editor on a new deck with one card that has the first GIF, which is saved.
async function makeCard(page: Page) {
  await find(page);
  await picks(page).first().click();
  await button(page, 'tambah').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
}

// A new visit, on which nothing found before is remembered. The cards are still closed.
async function openAgain(page: Page) {
  await reloadStored(page);
  await button(page, `ubah ${TODAY}`).click();
  await expect(button(page, 'intip')).toBeEnabled();
}

async function comeBack(page: Page) {
  await openAgain(page);
  await button(page, 'intip').click();
}

/** Opens the cards, and waits until the answer to the request for an address ending in `ending` is all in. */
async function peekUntilAnswered(page: Page, ending: string) {
  const answered = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(ending));
  await button(page, 'intip').click();
  await (await answered).finished();
}

async function readAll(page: Page, store: string): Promise<unknown[]> {
  return page.evaluate(
    ({ name, store }) =>
      new Promise<unknown[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const reading = opening.result.transaction(store).objectStore(store).getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            opening.result.close();
            resolve(reading.result);
          };
        };
      }),
    { name: DB_NAME, store },
  );
}

/** Holds the answer to a search until the returned function is called. */
function holdSearch(klipy: Klipy): () => void {
  const { search } = klipy;
  let go = () => {};
  const released = new Promise<void>((resolve) => (go = resolve));
  klipy.search = async (route, page) => {
    await released;
    await search(route, page);
  };
  return go;
}

/** The browser writes a request that went wrong to the console by itself. */
async function expectLogged(errors: string[], part: string) {
  await expect.poll(() => errors).toEqual([expect.stringContaining(part)]);
  errors.length = 0;
}

test('the search starts out empty on both tabs, so that its placeholder shows', async ({ page, klipy, giphy }) => {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('kucing');
  await button(page, 'cari GIF').click();
  await expect(query(page)).toBeFocused();
  for (const name of ['KLIPY', 'GIPHY'] as const) {
    await tab(page, name).click();
    await expect(query(page)).toHaveValue('');
    await expect(query(page)).toHaveAttribute('placeholder', `Search ${name}`);
  }
  await button(page, 'cari foto').click();
  await expect(photoQuery(page)).toHaveValue('kucing');
  expect(klipy.searches.length + giphy.searches.length).toBe(0);
});

test('what the providers want said in English is marked as English', async ({ page }) => {
  await openSearch(page);
  await expect(page.getByText('Powered by KLIPY', { exact: true })).toHaveAttribute('lang', 'en');
  await tab(page, 'GIPHY').click();
  await expect(mark(page)).toHaveAttribute('lang', 'en');
});

test('nothing is asked before the form is sent, and then once', async ({ page, klipy }) => {
  await openSearch(page);
  await expect(
    page.getByText(
      'kata yang lu cari dikirim ke KLIPY. kartu cuma nyimpen nomor GIF-nya, jadi GIF-nya cuma muncul pas online.',
      { exact: true },
    ),
  ).toBeVisible();
  await query(page).fill('kucing oren');
  expect(klipy.searches.length).toBe(0);

  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
  await expect(button(page, 'cari')).toBeFocused();
  expect(klipy.searches.map(paramsOf)).toEqual([
    { q: 'kucing oren', page: '1', per_page: '12', content_filter: 'off', locale: 'id_ID' },
  ]);
  await expectDrawn(picks(page).first().locator('img'));
  await expect(picks(page).first().locator('img')).toHaveAttribute('alt', '');
  await expect(newCard(page)).toHaveValue('kucing');
  await expect(cardCount(page, 0)).toBeVisible();
});

test('a blank query is not sent', async ({ page, klipy }) => {
  await openSearch(page, '');
  await query(page).fill('  ');
  await button(page, 'cari').click();
  await expect(query(page)).toBeFocused();
  await expect(page.getByText(NONE)).toHaveCount(0);
  expect(klipy.searches.length).toBe(0);
});

test('a picked GIF is stored as its number and nothing else', async ({ page, klipy }) => {
  await find(page);
  await picks(page).first().click();
  await expect(query(page)).toHaveCount(0);
  await expect(button(page, 'cari GIF')).toBeFocused();
  await expectDrawn(draftForm(page).locator('img'));
  await expect(inside(draftForm(page), 'hapus GIF')).toBeVisible();
  await expect(inside(draftForm(page), 'hapus foto')).toHaveCount(0);
  expect(klipy.lookups.length).toBe(0);

  await button(page, 'selesai').click();
  await expect(button(page, `ubah ${TODAY}`)).toBeVisible();
  await reloadStored(page);
  await expect(button(page, `ubah ${TODAY}`)).toBeVisible();
  expect(await readAll(page, STORES.decks)).toEqual([
    expect.objectContaining({ cards: [{ id: expect.any(String), text: 'kucing', media: FIRST }] }),
  ]);
  expect(await readAll(page, STORES.media)).toEqual([]);

  await button(page, `ubah ${TODAY}`).click();
  await expect(cardCount(page, 1)).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
  await button(page, 'intip').click();
  await expectDrawn(row(page, 'kucing').locator('img'));
  await expect(badge(row(page, 'kucing'))).toHaveCount(0);
  expect(klipy.lookups.map(paramsOf)).toEqual([{ ids: FIRST.id }]);
});

test('the same query is not asked for again', async ({ page, klipy }) => {
  await find(page);
  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
  await button(page, 'tutup pencarian GIF').click();
  await expect(query(page)).toHaveCount(0);
  await expect(button(page, 'cari GIF')).toBeFocused();
  await button(page, 'cari GIF').click();
  await query(page).fill('kucing');
  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
  expect(klipy.searches.length).toBe(1);
});

test.describe('lagi', () => {
  test('puts the next page under the first', async ({ page, klipy }) => {
    await find(page);
    // The words that were searched for count, and not what was typed since.
    await query(page).fill('anjing');
    await button(page, 'lagi').click();
    await expectPicks(page, [...NAMES, ...NAMES_AFTER]);
    await expect(picks(page).nth(3)).toBeFocused();
    await expect(button(page, 'lagi')).toHaveCount(0);
    expect(klipy.searches.map(({ searchParams }) => [searchParams.get('q'), searchParams.get('page')])).toEqual([
      ['kucing', '1'],
      ['kucing', '2'],
    ]);
  });

  test('leaves out a GIF that is there already', async ({ page, klipy }) => {
    await find(page);
    klipy.search = (route) => reply(route, klipySearch);
    await button(page, 'lagi').click();
    await expect(button(page, 'lagi')).toBeFocused();
    await expectPicks(page, NAMES);
  });

  test('that fails keeps what was found and can be asked again', async ({ page, klipy, errors }) => {
    await find(page);
    const { search } = klipy;
    klipy.search = (route) => route.abort();
    await button(page, 'lagi').click();
    await expect(page.getByRole('alert')).toHaveText(FAILED);
    await expect(button(page, 'lagi')).toBeFocused();
    await expectPicks(page, NAMES);
    await expectLogged(errors, 'ERR_FAILED');

    klipy.search = search;
    await button(page, 'lagi').click();
    await expectPicks(page, [...NAMES, ...NAMES_AFTER]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('says so when there is none', async ({ page, klipy }) => {
  klipy.search = (route) => reply(route, nothingFound);
  await openSearch(page);
  await button(page, 'cari').click();
  await expect(page.getByRole('status').filter({ hasText: NONE })).toBeVisible();
  await expect(picks(page)).toHaveCount(0);
  await expect(button(page, 'lagi')).toHaveCount(0);
});

test('says so when the limit is reached', async ({ page, klipy, errors }) => {
  klipy.search = (route) => route.fulfill({ status: 429, headers: withCors('text/plain'), body: 'slow down' });
  await openSearch(page);
  await button(page, 'cari').click();
  await expect(page.getByRole('alert')).toHaveText(LIMIT);
  await expectLogged(errors, '429');
});

test('says so when the request fails', async ({ page, klipy, errors }) => {
  klipy.search = (route) => route.abort();
  await openSearch(page);
  await button(page, 'cari').click();
  await expect(page.getByRole('alert')).toHaveText(FAILED);
  await expect(button(page, 'cari')).toBeFocused();
  await expectLogged(errors, 'ERR_FAILED');
});

test('is not asked for while offline', async ({ page, context, klipy }) => {
  await openSearch(page);
  await context.setOffline(true);
  await button(page, 'cari').click();
  await expect(page.getByRole('alert')).toHaveText(OFFLINE);
  expect(klipy.searches.length).toBe(0);
});

test('a GIF whose image does not load is left out', async ({ page }) => {
  await page.route('https://static.klipy.com/**/L445glOu.webp', (route) =>
    route.fulfill({ headers: withCors('image/webp'), body: 'bukan gambar' }),
  );
  await openSearch(page);
  await button(page, 'cari').click();
  await expectPicks(page, NAMES.slice(1));
});

test('says the search failed when no image loads', async ({ page }) => {
  await page.route('https://static.klipy.com/**/*.webp', (route) =>
    route.fulfill({ headers: withCors('image/webp'), body: 'bukan gambar' }),
  );
  await openSearch(page);
  await button(page, 'cari').click();
  await expect(page.getByRole('alert')).toHaveText(FAILED);
  await expect(picks(page)).toHaveCount(0);
  await expect(page.getByText(NONE)).toHaveCount(0);
});

test('a GIF without a title has a name all the same', async ({ page, klipy }) => {
  const { data } = klipySearch;
  const items = data.data.map((item, i) => (i === 1 ? { ...item, title: '' } : item));
  klipy.search = (route) => reply(route, { ...klipySearch, data: { ...data, data: items } });
  await openSearch(page);
  await button(page, 'cari').click();
  await expectPicks(page, NAMES.with(1, 'pake GIF ini'));
});

test('hapus GIF takes the GIF off', async ({ page }) => {
  await makeCard(page);
  await button(page, 'intip').click();
  await button(page, 'ubah kartu kucing').click();
  await expectDrawn(rowForm(page).locator('img'));
  await inside(rowForm(page), 'hapus GIF').click();
  await expect(inside(rowForm(page), 'foto dari galeri')).toBeFocused();
  await expect(rowForm(page).locator('img')).toHaveCount(0);
  await expect(badge(rowForm(page))).toHaveCount(0);
  await button(page, 'simpen').click();
  await expect(button(page, 'ubah kartu kucing')).toBeFocused();
  await expect(page.locator('img')).toHaveCount(0);
  await expect
    .poll(() => readAll(page, STORES.decks))
    .toEqual([expect.objectContaining({ cards: [{ id: expect.any(String), text: 'kucing' }] })]);
});

test('a GIF that is gone shows as a square, and can still be taken off', async ({ page, klipy }) => {
  await makeCard(page);
  klipy.items = 'nothing';
  await openAgain(page);
  await peekUntilAnswered(page, '/gifs/items');
  await expect(badge(row(page, 'kucing'))).toBeVisible();
  expect(klipy.lookups.length).toBe(1);
  await expect(page.locator('img')).toHaveCount(0);
  expect(await boxOf(badge(row(page, 'kucing')))).toMatchObject({ width: 44, height: 44 });

  await button(page, 'ubah kartu kucing').click();
  await expect(badge(rowForm(page))).toBeVisible();
  await inside(rowForm(page), 'hapus GIF').click();
  await expect(badge(rowForm(page))).toHaveCount(0);
  await button(page, 'simpen').click();
  await expect(button(page, 'ubah kartu kucing')).toBeFocused();
  await expect(badge(row(page, 'kucing'))).toHaveCount(0);
});

test('the GIFs of all cards are looked up in one request', async ({ page, klipy }) => {
  await openSetup(page);
  await openNewDeck(page);
  const texts = ['kucing', 'oren', 'garong'];
  for (const [i, text] of texts.entries()) {
    await newCard(page).fill(text);
    await button(page, 'cari GIF').click();
    await query(page).fill('kucing');
    await button(page, 'cari').click();
    await picks(page).nth(i).click();
    await button(page, 'tambah').click();
    await expect(cardCount(page, i + 1)).toBeVisible();
  }
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
  expect(klipy.lookups.length).toBe(0);

  await comeBack(page);
  await expectDrawn(row(page, 'kucing').locator('img'));
  // The recorded reply has only the first of them.
  for (const text of texts.slice(1)) await expect(badge(row(page, text))).toBeVisible();
  const asked = klipy.lookups.map(({ searchParams }) => searchParams.get('ids')?.split(',').toSorted());
  expect(asked).toEqual([klipySearch.data.data.map(({ id }) => `${id}`).toSorted()]);
});

test('a still that does not load shows as a square', async ({ page }) => {
  await makeCard(page);
  await page.route('https://static.klipy.com/**/*.jpg', (route) =>
    route.fulfill({ headers: withCors('image/jpeg'), body: 'bukan gambar' }),
  );
  await openAgain(page);
  // The square is there during the lookup too, and makes way for the still before that one turns out broken.
  await peekUntilAnswered(page, '.jpg');
  await expect(badge(row(page, 'kucing'))).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
});

test('only one of the two searches is open', async ({ page }) => {
  await openSearch(page);
  await expect(photoQuery(page)).toHaveCount(0);
  await button(page, 'cari foto').click();
  await expect(photoQuery(page)).toBeFocused();
  await expect(query(page)).toHaveCount(0);
  await button(page, 'cari GIF').click();
  await expect(query(page)).toBeFocused();
  await expect(photoQuery(page)).toHaveCount(0);
});

test.describe('the tabs', () => {
  async function expectSelected(page: Page, name: 'KLIPY' | 'GIPHY') {
    const other = name === 'KLIPY' ? 'GIPHY' : 'KLIPY';
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, other)).toHaveAttribute('aria-selected', 'false');
    // Only the selected one is reached with Tab.
    await expect(tab(page, name)).toHaveAttribute('tabindex', '0');
    await expect(tab(page, other)).toHaveAttribute('tabindex', '-1');
    await expect(page.getByRole('tabpanel')).toHaveCount(1);
    await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible();
    await expect(query(page)).toHaveAttribute('placeholder', `Search ${name}`);
  }

  async function findOnGiphy(page: Page) {
    await tab(page, 'GIPHY').click();
    await query(page).fill('kucing');
    await button(page, 'cari').click();
    await expectPicks(page, GIPHY_NAMES);
  }

  test('are operated with the arrow keys, Home and End', async ({ page }) => {
    await openSearch(page);
    await expect(page.getByRole('tablist', { name: 'sumber GIF', exact: true }).getByRole('tab')).toHaveText(['KLIPY', 'GIPHY']);
    await expectSelected(page, 'KLIPY');
    await page.keyboard.press('Shift+Tab');
    await expect(tab(page, 'KLIPY')).toBeFocused();
    const steps = [
      ['ArrowRight', 'GIPHY'],
      ['ArrowRight', 'KLIPY'],
      ['ArrowLeft', 'GIPHY'],
      ['ArrowLeft', 'KLIPY'],
      ['End', 'GIPHY'],
      ['End', 'GIPHY'],
      ['Home', 'KLIPY'],
    ] as const;
    for (const [key, name] of steps) {
      await page.keyboard.press(key);
      await expect(tab(page, name)).toBeFocused();
      await expectSelected(page, name);
    }
    for (const name of ['KLIPY', 'GIPHY'] as const) {
      const { width, height } = await boxOf(tab(page, name));
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }
  });

  test('a search on GIPHY is one request, with nothing about the player in it', async ({ page, klipy, giphy }) => {
    await openSearch(page);
    await tab(page, 'GIPHY').click();
    await expect(tab(page, 'GIPHY')).toBeFocused();
    await expect(page.getByText('kata yang lu cari dikirim ke GIPHY.')).toBeVisible();
    expect(giphy.searches.length).toBe(0);
    await query(page).fill('kucing');
    await button(page, 'cari').click();
    await expectPicks(page, GIPHY_NAMES);
    await expectDrawn(picks(page).first().locator('img'));
    expect(giphy.searches.map(paramsOf)).toEqual([
      { api_key: 'given', q: 'kucing', limit: '12', offset: '0', lang: 'id' },
    ]);
    expect(klipy.searches.length).toBe(0);
  });

  test('the mark of GIPHY is on its tab only, unchanged and large enough, and KLIPY is named on its own', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openSearch(page);
    const klipyLine = page.getByText('Powered by KLIPY', { exact: true });
    await expect(mark(page)).toHaveCount(0);
    await expect(klipyLine).toBeVisible();
    await tab(page, 'GIPHY').click();
    await expectDrawn(mark(page));
    await expect(klipyLine).toBeHidden();
    const natural = await mark(page).evaluate((img) => {
      if (!(img instanceof HTMLImageElement)) throw new Error('not an image');
      return { width: img.naturalWidth, height: img.naturalHeight };
    });
    const { width, height } = await boxOf(mark(page));
    expect(width).toBeGreaterThanOrEqual(100);
    expect(width / height).toBeCloseTo(natural.width / natural.height, 1);
    await tab(page, 'KLIPY').click();
    await expect(mark(page)).toHaveCount(0);
    await expect(klipyLine).toBeVisible();
  });

  test('a GIF picked on GIPHY is stored as its ID and nothing else', async ({ page, giphy }) => {
    await openSearch(page);
    await findOnGiphy(page);
    await picks(page).first().click();
    await expect(button(page, 'cari GIF')).toBeFocused();
    await expectDrawn(thumbnail(draftForm(page)));
    await button(page, 'tambah').click();
    await expect(cardCount(page, 1)).toBeVisible();
    await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
    expect(await readAll(page, STORES.decks)).toEqual([
      expect.objectContaining({ cards: [{ id: expect.any(String), text: 'kucing', media: GIPHY_FIRST }] }),
    ]);
    expect(await readAll(page, STORES.media)).toEqual([]);
    expect(giphy.lookups.length).toBe(0);
  });

  test('each keeps what it had, and switching sends nothing', async ({ page, klipy, giphy }) => {
    await find(page);
    await findOnGiphy(page);
    await query(page).fill('anjing');
    for (let n = 0; n < 2; n++) {
      await tab(page, 'KLIPY').click();
      await expectPicks(page, NAMES);
      await expect(query(page)).toHaveValue('kucing');
      await tab(page, 'GIPHY').click();
      await expectPicks(page, GIPHY_NAMES);
      await expect(query(page)).toHaveValue('anjing');
    }
    expect(klipy.searches.length).toBe(1);
    expect(giphy.searches.length).toBe(1);
  });

  test('an answer that comes after a switch waits on its own tab', async ({ page, klipy }) => {
    await openSearch(page);
    const release = holdSearch(klipy);
    await button(page, 'cari').click();
    await expect(loading(page)).toBeFocused();
    await tab(page, 'GIPHY').click();
    await expect(loading(page)).toHaveCount(0);
    await expect(button(page, 'cari')).toBeEnabled();
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/gifs/search'));
    release();
    await (await answered).finished();
    await expect(page.locator('img[src*="klipy"]')).toHaveCount(NAMES.length);
    await expect(tab(page, 'GIPHY')).toBeFocused();
    await expect(picks(page)).toHaveCount(0);
    await tab(page, 'KLIPY').click();
    await expectPicks(page, NAMES);
  });

  test('offline the mark of GIPHY still shows', async ({ page, context }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await openSearch(page);
    await tab(page, 'GIPHY').click();
    await expectDrawn(mark(page));
  });
});

test.describe('next to a photo', () => {
  async function pickPhoto(page: Page) {
    const opening = page.waitForEvent('filechooser');
    await button(page, 'foto dari galeri').click();
    await (await opening).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await file('still.jpg') });
  }

  test('a GIF takes the place of a stored one', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    await newCard(page).fill('kucing');
    await pickPhoto(page);
    await expect(button(page, 'hapus foto')).toBeVisible();
    expect(await readAll(page, STORES.media)).toHaveLength(1);

    await button(page, 'cari GIF').click();
    await query(page).fill('kucing');
    await button(page, 'cari').click();
    await picks(page).first().click();
    await expect(button(page, 'hapus GIF')).toBeVisible();
    await expect(button(page, 'hapus foto')).toHaveCount(0);
    await expect.poll(() => readAll(page, STORES.media)).toEqual([]);
  });

  test('no GIF can be picked while one is being prepared', async ({ page }) => {
    await find(page);
    await page.evaluate(() => {
      HTMLCanvasElement.prototype.toBlob = () => {}; // never done
    });
    await pickPhoto(page);
    await expect(page.getByRole('status').filter({ hasText: 'lagi nyiapin foto' })).toBeVisible();
    await expect(picks(page).first()).toBeDisabled();
    await expect(button(page, 'cari')).toBeDisabled();
    await expect(button(page, 'cari GIF')).toBeDisabled();
  });
});

test.describe('while a search is on its way', () => {
  test('the line about the wait holds the focus', async ({ page, klipy }) => {
    await openSearch(page);
    const release = holdSearch(klipy);
    await button(page, 'cari').click();
    await expect(loading(page)).toBeFocused();
    await expect(button(page, 'cari')).toBeDisabled();
    for (const name of ['tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
    release();
    await expectPicks(page, NAMES);
    await expect(loading(page)).toHaveCount(0);
    await expect(button(page, 'cari')).toBeFocused();
  });

  const leaves: [string, string][] = [
    ['the search', 'tutup pencarian GIF'],
    ['the editor', 'selesai'],
  ];
  for (const [name, leave] of leaves) {
    test(`leaving ${name} shows nothing later`, async ({ page, klipy }) => {
      await openSearch(page);
      const release = holdSearch(klipy);
      await button(page, 'cari').click();
      await expect(loading(page)).toBeVisible();
      await button(page, leave).click();
      await expect(query(page)).toHaveCount(0);
      const answered = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/gifs/search'));
      release();
      await (await answered).finished();
      await page.evaluate(() => new Promise((resolve) => queueMicrotask(() => resolve(null))));
      await expect(picks(page)).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  }
});

test('works with the keyboard alone', async ({ page }) => {
  const focusIsLost = () => page.evaluate(() => document.activeElement === null || document.activeElement === document.body);
  async function tabTo(target: Locator) {
    for (let presses = 0; presses < 12; presses++) {
      await page.keyboard.press('Tab');
      expect(await focusIsLost()).toBe(false);
      if (await target.evaluate((element) => element === document.activeElement)) return;
    }
    throw new Error(`not reached with Tab: ${target}`);
  }

  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('kucing');
  await tabTo(button(page, 'cari GIF'));
  await page.keyboard.press('Enter');
  await expect(query(page)).toBeFocused();
  await page.keyboard.type('kucing');
  await page.keyboard.press('Enter');
  await expectPicks(page, NAMES);
  await expect(query(page)).toBeFocused();

  await tabTo(button(page, 'cari'));
  await page.keyboard.press('Enter');
  await expectPicks(page, NAMES);
  await expect(button(page, 'cari')).toBeFocused();

  await tabTo(button(page, 'lagi'));
  await page.keyboard.press('Enter');
  await expect(picks(page).nth(3)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(picks(page).nth(2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'cari GIF')).toBeFocused();
  await expect(query(page)).toHaveCount(0);

  await tabTo(button(page, 'hapus GIF'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'foto dari galeri')).toBeFocused();
});

test('on a phone the results are three to a row, and every button is large enough', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await find(page);
  const boxes = await Promise.all((await picks(page).all()).map(boxOf));
  expect(new Set(boxes.map(({ y }) => y)).size).toBe(1);
  expect(boxes.map(({ x }) => x)).toEqual(boxes.map(({ x }) => x).toSorted((a, b) => a - b));

  const buttons = [button(page, 'cari'), button(page, 'tutup pencarian GIF'), button(page, 'lagi'), ...(await picks(page).all())];
  for (const target of buttons) {
    const { width, height } = await boxOf(target);
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  }

  await button(page, 'lagi').click();
  const next = await boxOf(picks(page).nth(3));
  const first = await boxOf(picks(page).first());
  expect(next.x).toBe(first.x);
  expect(next.y).toBeGreaterThan(first.y);
});

test.describe('the credit of a GIF in the editor', () => {
  const byBuxxi = (part: Locator) => part.getByText('oleh buxxi', { exact: true });
  const list = (page: Page) => page.getByRole('list').filter({ has: page.getByRole('button', { name: /^ubah kartu / }) });
  const editorOf = (page: Page) => page.getByRole('main');

  async function pickOn(page: Page, name: 'KLIPY' | 'GIPHY', text: string) {
    await newCard(page).fill(text);
    await button(page, 'cari GIF').click();
    await tab(page, name).click();
    await query(page).fill('kucing');
    await button(page, 'cari').click();
    await picks(page).first().click();
    await expect(query(page)).toHaveCount(0);
  }

  async function addDraft(page: Page, count: number) {
    await button(page, 'tambah').click();
    await expect(cardCount(page, count)).toBeVisible();
    // The line that says so is there from the first card on.
    await expect
      .poll(async () => (await readAll(page, STORES.decks)).map((deck) => (deck as { cards: unknown[] }).cards.length))
      .toEqual([count]);
  }

  test('is in the form of a new card', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    const form = draftForm(page);
    await pickOn(page, 'GIPHY', 'enggak');
    await expectDrawn(markIn(form));
    expect((await boxOf(markIn(form))).width).toBeGreaterThanOrEqual(100);
    await expect(byBuxxi(form)).toBeVisible();
    await expect(klipyIn(form)).toHaveCount(0);

    await pickOn(page, 'KLIPY', 'kucing'); // in the place of the other
    await expect(klipyIn(form)).toBeVisible();
    await expect(markIn(form)).toHaveCount(0);
    await expect(form.getByText(/^oleh /)).toHaveCount(0);

    await inside(form, 'hapus GIF').click();
    await expect(klipyIn(form)).toHaveCount(0);
  });

  test('is in the form of a card being changed', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    await pickOn(page, 'GIPHY', 'enggak');
    await addDraft(page, 1);
    await pickOn(page, 'KLIPY', 'kucing');
    await addDraft(page, 2);
    await comeBack(page);

    await button(page, 'ubah kartu enggak').click();
    await expectDrawn(markIn(rowForm(page)));
    await expect(byBuxxi(rowForm(page))).toBeVisible();
    await expect(klipyIn(rowForm(page))).toHaveCount(0);
    await button(page, 'batal').click();

    await button(page, 'ubah kartu kucing').click();
    await expect(klipyIn(rowForm(page))).toBeVisible();
    await expect(markIn(rowForm(page))).toHaveCount(0);
  });

  test('is above the open cards once for each provider, and nowhere while they are closed', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    const editor = editorOf(page);
    await pickOn(page, 'KLIPY', 'kucing');
    await addDraft(page, 1);
    await button(page, 'intip').click();
    await expect(klipyIn(editor)).toHaveCount(1);
    await expect(markIn(editor)).toHaveCount(0);

    await button(page, 'tutup daftar kartu').click();
    await expect(klipyIn(editor)).toHaveCount(0);
    await pickOn(page, 'KLIPY', 'oren');
    await addDraft(page, 2);
    await pickOn(page, 'GIPHY', 'enggak');
    await addDraft(page, 3);
    await pickOn(page, 'GIPHY', 'garong');
    await addDraft(page, 4);
    await openAgain(page);
    await expect(klipyIn(editor)).toHaveCount(0);
    await expect(markIn(editor)).toHaveCount(0);
    await expect(editor.getByText(/^oleh /)).toHaveCount(0);

    await button(page, 'intip').click();
    await expect(klipyIn(editor)).toHaveCount(1);
    await expect(markIn(editor)).toHaveCount(1);
    await expectDrawn(markIn(editor));
    const top = (await boxOf(list(page))).y;
    for (const credit of [klipyIn(editor), markIn(editor)]) {
      const { y, height } = await boxOf(credit);
      expect(y + height).toBeLessThanOrEqual(top);
    }
    // Who posted a GIF is told at its own card.
    for (const text of ['enggak', 'garong']) await expect(byBuxxi(row(page, text))).toBeVisible();
    for (const text of ['kucing', 'oren']) await expect(row(page, text).getByText(/^oleh /)).toHaveCount(0);
  });

  test('is only the mark when the GIF is gone', async ({ page, giphy }) => {
    await openSetup(page);
    await openNewDeck(page);
    await pickOn(page, 'GIPHY', 'enggak');
    await addDraft(page, 1);
    giphy.items = { ...giphyByIds, data: [] };
    await openAgain(page);
    await peekUntilAnswered(page, '/v1/gifs');
    await button(page, 'ubah kartu enggak').click();
    await expect(badge(rowForm(page))).toBeVisible();
    await expectDrawn(markIn(rowForm(page)));
    await expect(rowForm(page).getByText(/^oleh /)).toHaveCount(0);
  });

  test('keeps the name of a poster from turning the text around it', async ({ page, giphy }) => {
    const [item] = giphySearch.data;
    const name = '\u202Eixxub';
    giphy.search = (route) => reply(route, { ...giphySearch, data: [{ ...item, user: { display_name: name } }] });
    await openSetup(page);
    await openNewDeck(page);
    await pickOn(page, 'GIPHY', 'enggak');
    await expect(draftForm(page).locator('bdi')).toHaveText(name);
  });
});

test('the results are three to a row, and four with more room', async ({ page }) => {
  await find(page);
  await button(page, 'lagi').click();
  await expectPicks(page, [...NAMES, ...NAMES_AFTER]);
  const inFirstRow = () =>
    picks(page).evaluateAll((all) => {
      const tops = all.map((one) => one.getBoundingClientRect().top);
      return tops.filter((top) => top === tops[0]).length;
    });
  for (const [width, columns] of [[639, 3], [640, 4]] as const) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(inFirstRow).toBe(columns);
  }
});

test.describe('during a round', () => {
  const DECK = 'campuran';
  const NOW = new Date('2026-01-01T10:00:00').getTime();
  /** What the recorded results say about each GIF, in their order. */
  const describeGif = ({ id, file }: (typeof MANY)[number]) => ({
    media: { kind: 'gif', provider: 'klipy', id: `${id}` },
    video: file.md.mp4.url,
    image: file.md.webp.url,
    still: file.md.jpg.url,
  });
  const gifs = klipySearch.data.data.map(describeGif);
  const [ORANGE, BLEH, HAPPY] = gifs;
  type Gif = (typeof gifs)[number];
  const CAT_NO: Gif = {
    media: GIPHY_FIRST,
    video: giphySearch.data[0].images.fixed_height.mp4,
    image: giphySearch.data[0].images.fixed_height.webp,
    still: giphySearch.data[0].images.fixed_height_still.url,
  };
  type Cards = Record<string, Gif | null>; // by the text of the card; null for one without media

  const TWO: Cards = { kucing: ORANGE, oren: BLEH };
  const BOTH: Cards = { kucing: ORANGE, enggak: CAT_NO };
  const EIGHT: Cards = Object.fromEntries(MANY.map((item, i) => [`kartu ${i}`, describeGif(item)]));
  const PHONE = { viewport: { width: 844, height: 292 }, hasTouch: true, isMobile: true };

  const video = (page: Page) => stage(page).locator('video');
  const place = (page: Page) => video(page).locator('..'); // what the stage shows and hides
  const image = (page: Page) => stage(page).locator('img');
  const source = (page: Page) => stage(page).getByText('KLIPY', { exact: true });
  // Not found by its role: on the stage it is not read out.
  const stageMark = (page: Page) => stage(page).getByAltText('Powered by GIPHY', { exact: true });
  const poster = (page: Page) => stage(page).getByText(/^oleh /);

  test.beforeEach(({ klipy }) => {
    klipy.items = 'asked';
  });

  /** From nothing to the setup with one deck of these cards, ticked. No GIF has been looked up by then. */
  async function openDeck(page: Page, cards: Cards) {
    await openSetup(page);
    await putDeck(page, DECK, cards);
    await page.reload();
    await deckBox(page, DECK).check();
  }

  /** Puts a deck straight into storage. The page reads it on its next load. */
  async function putDeck(page: Page, name: string, cards: Cards) {
    const deck = {
      id: `deck:${name}`,
      name,
      style: 'jelasin',
      createdAt: NOW,
      updatedAt: NOW,
      cards: Object.entries(cards).map(([text, gif]) => ({ id: text, text, ...(gif && { media: gif.media }) })),
    };
    await page.evaluate(
      ({ name, store, deck }) =>
        new Promise<void>((resolve, reject) => {
          const opening = indexedDB.open(name);
          opening.onerror = () => reject(opening.error);
          opening.onsuccess = () => {
            const writing = opening.result.transaction(store, 'readwrite');
            writing.objectStore(store).put(deck);
            writing.onerror = () => reject(writing.error);
            writing.oncomplete = () => {
              opening.result.close();
              resolve();
            };
          };
        }),
      { name: DB_NAME, store: STORES.decks, deck },
    );
  }

  // From the setup, with the deck ticked, to the first card.
  async function playFirst(page: Page): Promise<string> {
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await tapReady(page);
    return passCountdown(page);
  }

  async function answer(page: Page) {
    await button(page, 'benar').click();
    await page.clock.runFor(KILAS);
  }

  async function nextCard(page: Page): Promise<string> {
    await answer(page);
    return passCover(page);
  }

  function gifOf(cards: Cards, text: string): Gif {
    const gif = cards[text];
    if (!gif) throw new Error(`no GIF: ${text}`);
    return gif;
  }

  const stateOf = (target: Locator) =>
    target.evaluate((node) => {
      if (!(node instanceof HTMLVideoElement)) throw new Error('not a video');
      const { paused, muted, loop, controls, autoplay, playsInline, currentTime, crossOrigin } = node;
      return { paused, muted, loop, controls, autoplay, playsInline, currentTime, crossOrigin };
    });

  async function expectPlaying(page: Page, gif: Gif) {
    await expect(place(page)).toHaveCSS('opacity', '1');
    await expect(video(page)).toHaveAttribute('src', gif.video);
    await expect.poll(async () => (await stateOf(video(page))).paused).toBe(false);
    const { currentTime } = await stateOf(video(page));
    await expect.poll(async () => (await stateOf(video(page))).currentTime).not.toBe(currentTime);
  }

  /**
   * `picture` is in the middle of the room left of the text, as large as fits there, and `credit`, the name of the
   * provider, hangs on its bottom edge, all inside the stage.
   */
  async function expectBeside(page: Page, picture: Locator, credit = source(page)) {
    await expect(credit).toBeVisible();
    const [whole, left, text, name] = await Promise.all([stage(page), picture, card(page), credit].map(boxOf));
    const middle = whole.x + whole.width / 2;
    expect(left.x).toBeGreaterThanOrEqual(whole.x);
    expect(left.x + left.width).toBeLessThanOrEqual(middle);
    const row = await boxOf(card(page).locator('xpath=../..'));
    expect(Math.abs(left.x + left.width / 2 - (row.x + row.width / 4))).toBeLessThan(whole.width / 50);
    expect(left.y).toBeGreaterThanOrEqual(row.y - 0.5);
    const down = (name.y + name.height - left.y) / row.height;
    expect(Math.max(left.width / (row.width / 2), down)).toBeGreaterThan(0.9);
    // None of the GIFs here is far from square.
    expect(left.width / left.height).toBeCloseTo(1, 0);
    expect(text.x).toBeGreaterThanOrEqual(middle);
    expect(text.x + text.width).toBeLessThanOrEqual(whole.x + whole.width);
    expect(name.x).toBeGreaterThanOrEqual(whole.x);
    expect(name.x + name.width).toBeLessThanOrEqual(middle);
    expect(name.y + name.height).toBeLessThanOrEqual(whole.y + whole.height);
    const gap = name.y - (left.y + left.height);
    expect(gap).toBeGreaterThanOrEqual(-1);
    expect(gap).toBeLessThanOrEqual(16);
  }

  /** The text has all the room, and nothing is beside it. */
  async function expectTextOnly(page: Page) {
    await expect(card(page)).toBeVisible();
    await expect(place(page)).toHaveCSS('opacity', '0');
    await expect(source(page)).toHaveCount(0);
    expect(await textShare(page)).toBeCloseTo(1);
  }

  /** How much of the room for the card the box of its text takes, from 0 to 1. */
  const textShare = (page: Page) =>
    card(page).evaluate((node) => {
      const box = node.parentElement;
      const room = box?.parentElement;
      if (!box || !room) throw new Error('no room around the card');
      return box.getBoundingClientRect().width / room.getBoundingClientRect().width;
    });

  /** Every request for a clip's video from now on, whoever makes it. */
  function watchVideos(page: Page): Request[] {
    const asked: Request[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('.mp4')) asked.push(request);
    });
    return asked;
  }

  /** Holds what the stage asks for, by address. The head start of a clip is let through. */
  async function holdVideos(page: Page): Promise<Map<string, Route>> {
    const held = new Map<string, Route>();
    await page.route('https://static.klipy.com/**/*.mp4', async (route) => {
      const request = route.request();
      if (request.resourceType() === 'media') held.set(request.url(), route);
      else await route.fallback();
    });
    return held;
  }

  async function release(held: Map<string, Route>, gif: Gif) {
    await expect.poll(() => held.has(gif.video)).toBe(true);
    await held.get(gif.video)?.fallback();
  }

  /** From now on every play of a clip ends in this error, until the returned function is called. Without a clip it is as before. */
  async function refusePlays(page: Page, name: string): Promise<() => Promise<void>> {
    const before = await page.evaluateHandle((error) => {
      const { play } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        return this.hasAttribute('src') ? Promise.reject(new DOMException('no', error)) : play.call(this);
      };
      return play;
    }, name);
    return () => before.evaluate((play) => void (HTMLMediaElement.prototype.play = play));
  }

  for (const [name, options] of [['on a computer', {}], ['on a phone held sideways', PHONE]] as const) {
    test.describe(name, () => {
      test.use(options);

      test('the clip plays beside the text, with its provider under it', async ({ page }) => {
        await openDeck(page, TWO);
        const text = await playFirst(page);
        await expectPlaying(page, gifOf(TWO, text));
        expect(await stateOf(video(page))).toMatchObject({
          paused: false,
          muted: true,
          loop: true,
          controls: false,
          autoplay: false,
          playsInline: true,
          crossOrigin: null,
        });
        await expectBeside(page, video(page));
        await expect(image(page)).toHaveCount(0);
        expect(await card(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        await expect(video(page)).toHaveAttribute('aria-hidden', 'true');
        const read = await stage(page).ariaSnapshot();
        expect(read).toContain(text);
        expect(read).not.toContain('video');
        expect(read).not.toContain('KLIPY');
      });

      test('GIPHY has its mark and the name of the poster under a clip, KLIPY has neither', async ({ page, klipy, giphy }) => {
        await openDeck(page, BOTH);
        let text = await playFirst(page);
        for (let n = 0; n < 2; n++) {
          if (n > 0) text = await nextCard(page);
          await expectPlaying(page, gifOf(BOTH, text));
          if (text === 'kucing') {
            await expectBeside(page, video(page));
            await expect(stageMark(page)).toHaveCount(0);
            await expect(poster(page)).toHaveCount(0);
            continue;
          }
          await expectBeside(page, video(page), stageMark(page));
          await expectDrawn(stageMark(page));
          await expect(source(page)).toHaveCount(0);
          await expect(poster(page)).toHaveText('oleh buxxi');
          await expect(poster(page).locator('bdi')).toHaveText('buxxi');
          const [logo, by] = [await boxOf(stageMark(page)), await boxOf(poster(page))];
          expect(logo.width).toBeGreaterThanOrEqual(100);
          expect(logo.width / logo.height).toBeCloseTo(641 / 136, 1);
          expect(by.x).toBeGreaterThan(logo.x + logo.width);
          expect(await poster(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
          expect(await stage(page).ariaSnapshot()).not.toMatch(/GIPHY|buxxi/);
        }
        await answer(page);
        await expectTotals(page, 2, 0, 0);
        await expect(page.getByText('GIF dari KLIPY dan GIPHY', { exact: true })).toBeVisible();
        await expectDrawn(mark(page));
        expect(klipy.lookups.map(({ searchParams }) => searchParams.get('ids'))).toEqual([ORANGE.media.id]);
        expect(giphy.lookups.map(paramsOf)).toEqual([
          { api_key: 'given', ids: CAT_NO.media.id },
        ]);
      });

      test('a long name of a poster is cut off beside the mark, also under an image', async ({ page, giphy }) => {
        const [item] = giphyByIds.data;
        const user = { ...item.user, display_name: 'nama yang panjang banget '.repeat(3).slice(0, 60) };
        giphy.items = { ...giphyByIds, data: [{ ...item, user }] };
        await page.route('https://*.giphy.com/**/*.mp4', (route) =>
          route.fulfill({ headers: withCors('video/mp4'), body: 'bukan video' }),
        );
        await openDeck(page, { enggak: CAT_NO });
        await playFirst(page);
        await expectDrawn(image(page).first());
        await expect(image(page).first()).toHaveAttribute('src', CAT_NO.image);
        await expectBeside(page, image(page).first(), stageMark(page));
        await expectBeside(page, image(page).first(), poster(page));
        const [logo, by] = [await boxOf(stageMark(page)), await boxOf(poster(page))];
        expect(by.x).toBeGreaterThan(logo.x + logo.width);
        expect(by.y + by.height).toBeLessThanOrEqual(logo.y + logo.height);
      });

      test('the image takes the place of a clip that does not play', async ({ page }) => {
        await page.route('https://static.klipy.com/**/*.mp4', (route) =>
          route.fulfill({ headers: withCors('video/mp4'), body: 'bukan video' }),
        );
        await openDeck(page, TWO);
        const text = await playFirst(page);
        await expectDrawn(image(page));
        await expect(image(page)).toHaveAttribute('src', gifOf(TWO, text).image);
        await expect(place(page)).toHaveCSS('opacity', '0');
        await expect(video(page)).not.toHaveAttribute('src');
        await expectBeside(page, image(page));
      });

      test('a card without media has all the room', async ({ page }) => {
        const cards = { kucing: ORANGE, polos: null };
        await openDeck(page, cards);
        let text = await playFirst(page);
        for (let n = 0; n < 2; n++) {
          if (n > 0) text = await nextCard(page);
          if (text === 'kucing') await expectPlaying(page, ORANGE);
          else {
            await expectTextOnly(page);
            await expect(image(page)).toHaveCount(0);
          }
        }
      });
    });
  }

  for (const [width, height] of [[1440, 900], [1180, 820], [844, 390]] as const) {
    test(`the provider is named right under the clip, ${width} by ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openDeck(page, { kucing: ORANGE });
      await playFirst(page);
      await expectPlaying(page, ORANGE);
      const [clip, name] = [await boxOf(video(page)), await boxOf(source(page))];
      expect(clip.width / clip.height).toBeCloseTo(320 / 310, 1);
      expect(Math.abs(name.y - (clip.y + clip.height))).toBeLessThanOrEqual(8);
    });
  }

  test('in an upright window without touch the clip is over the text', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await openDeck(page, { kucing: ORANGE });
    await playFirst(page);
    await expectPlaying(page, ORANGE);
    const [clip, name, text] = [await boxOf(video(page)), await boxOf(source(page)), await boxOf(card(page))];
    expect(Math.abs(name.y - (clip.y + clip.height))).toBeLessThanOrEqual(8);
    expect(text.y).toBeGreaterThanOrEqual(name.y + name.height);
    expect(clip.height).toBeGreaterThan(1180 / 3);
    expect(text.width).toBeGreaterThan(820 / 2);
  });

  /** The share of the room the text takes, on every frame from now on. Call before the page is opened. */
  async function watchShares(page: Page): Promise<() => Promise<number[]>> {
    await page.addInitScript(() => {
      // From before the clock of the test takes its place.
      const nextFrame = window.requestAnimationFrame.bind(window);
      const shares: number[] = [];
      Reflect.set(window, 'shares', shares);
      const look = () => {
        nextFrame(look);
        const box = document.querySelector('[data-card]')?.parentElement;
        const room = box?.parentElement;
        if (box && room) shares.push(box.getBoundingClientRect().width / room.getBoundingClientRect().width);
      };
      nextFrame(look);
    });
    return () => page.evaluate(() => Reflect.get(window, 'shares') as number[]);
  }
  const changes = (all: readonly number[]) => all.filter((share, i) => i > 0 && Math.abs(share - all[i - 1]) > 0.01);

  test('the text keeps its room until the clip runs, and makes way once', async ({ page }) => {
    const shares = await watchShares(page);
    const held = await holdVideos(page);
    await openDeck(page, { kucing: ORANGE });
    await playFirst(page);
    await expect.poll(() => held.has(ORANGE.video)).toBe(true);
    const before = (await shares()).length;
    await expect.poll(async () => (await shares()).length).toBeGreaterThan(before + 10);
    expect((await shares()).every((share) => share > 0.99)).toBe(true);

    await release(held, ORANGE);
    await expectPlaying(page, ORANGE);
    await expect.poll(async () => (await shares()).at(-1)).toBeLessThan(0.5);
    expect(changes(await shares())).toHaveLength(1);
  });

  test('one lookup serves every session', async ({ page, klipy }) => {
    const cards = { kucing: ORANGE, oren: BLEH, garong: HAPPY };
    await openDeck(page, cards);
    expect(klipy.lookups.length).toBe(0);
    let text = await playFirst(page);
    for (let n = 0; n < 3; n++) {
      if (n > 0) text = await nextCard(page);
      await expectPlaying(page, gifOf(cards, text));
    }
    await answer(page);
    await expectTotals(page, 3, 0, 0);

    await goOn(page, 'main lagi');
    await tapReady(page);
    await expectPlaying(page, gifOf(cards, await passCountdown(page)));
    await button(page, 'udahan').click();
    await goOn(page, 'balik');
    await expectPlaying(page, gifOf(cards, await playFirst(page)));
    expect(klipy.lookups.map(({ searchParams }) => searchParams.get('ids')?.split(',').toSorted())).toEqual([
      gifs.map(({ media }) => media.id).toSorted(),
    ]);
  });

  test('once the browser refuses to play, no later clip is asked for', async ({ page }) => {
    const asked = watchVideos(page);
    await openDeck(page, EIGHT);
    await refusePlays(page, 'NotAllowedError');
    let text = await playFirst(page);
    await expect(image(page)).toHaveAttribute('src', gifOf(EIGHT, text).image);
    await expectBeside(page, image(page));
    // Every source the video gets from here on.
    await video(page).evaluate((node) => {
      const sources: (string | null)[] = [];
      Reflect.set(window, 'sources', sources);
      new MutationObserver(() => sources.push(node.getAttribute('src'))).observe(node, { attributeFilter: ['src'] });
    });
    const before = asked.length;
    expect(before).toBeLessThan(8);
    for (let n = 0; n < 5; n++) {
      text = await nextCard(page);
      await expect(image(page)).toHaveAttribute('src', gifOf(EIGHT, text).image);
      await expectBeside(page, image(page));
    }
    expect(await page.evaluate(() => Reflect.get(window, 'sources'))).toEqual([]);
    // By fetch or by the video.
    expect(asked.length).toBe(before);
  });

  test('a round after one where the browser refused to play tries the clips again', async ({ page }) => {
    await openDeck(page, TWO);
    const allowPlays = await refusePlays(page, 'NotAllowedError');
    const rounds = [
      () => goOn(page, 'main lagi'),
      async () => {
        await goOn(page, 'balik');
        await goOn(page, 'mulai');
      },
    ];
    let text = await playFirst(page);
    for (const startAgain of rounds) {
      await expect(image(page)).toHaveAttribute('src', gifOf(TWO, text).image);
      await button(page, 'udahan').click();
      await allowPlays();
      await startAgain();
      await tapReady(page);
      text = await passCountdown(page);
      await expectPlaying(page, gifOf(TWO, text));
      await expect(image(page)).toHaveCount(0);

      await refusePlays(page, 'NotAllowedError');
      text = await nextCard(page);
    }
  });

  const motion = (page: Page) => page.getByRole('checkbox', { name: 'GIF gerak', exact: true });
  const NOTE = 'perangkat lu diatur buat ngurangin gerakan, jadi GIF tampil diam.';

  async function expectStill(page: Page, asked: Request[]) {
    const first = await playFirst(page);
    await expect(image(page)).toHaveAttribute('src', gifOf(TWO, first).still);
    await expectBeside(page, image(page));
    const second = await nextCard(page);
    await expect(image(page)).toHaveAttribute('src', gifOf(TWO, second).still);
    await expectBeside(page, image(page));
    expect(asked.length).toBe(0);
  }

  test('GIFs hold still when the setting says so', async ({ page }) => {
    const asked = watchVideos(page);
    await openDeck(page, TWO);
    await openSettings(page);
    await expect(motion(page)).toBeChecked();
    await expect(page.getByText(NOTE)).toHaveCount(0);
    await motion(page).uncheck();
    await expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject({ gifMotion: false });
    await page.reload();
    await openSettings(page);
    await expect(motion(page)).not.toBeChecked();
    await expectStill(page, asked);
  });

  test.describe('with less motion asked for', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    test('GIFs hold still, and the setting says why', async ({ page }) => {
      const asked = watchVideos(page);
      await openDeck(page, TWO);
      await openSettings(page);
      await expect(page.getByText(NOTE, { exact: true })).toBeVisible();
      await expect(motion(page)).toHaveAccessibleDescription(NOTE);
      await expect(motion(page)).toBeDisabled();
      await expect(motion(page)).not.toBeChecked();
      await expectStill(page, asked);
    });
  });

  test('a GIF that is gone plays as text', async ({ page, klipy }) => {
    klipy.items = 'nothing';
    await openDeck(page, TWO);
    await playFirst(page);
    expect(klipy.lookups.length).toBe(1);
    await expectTextOnly(page);
    await nextCard(page);
    await expectTextOnly(page);
    await expect(page.locator('img')).toHaveCount(0);
    await answer(page);
    await expectTotals(page, 2, 0, 0);
  });

  test('a GIF that GIPHY answers 404 for plays as text, and holds no later lookup back', async ({ page, giphy, errors }) => {
    const GONE: Gif = { ...CAT_NO, media: { ...GIPHY_FIRST, id: 'udahGakAda' } };
    giphy.gone = [GONE.media.id];
    await openSetup(page);
    await putDeck(page, 'ilang', { ilang: GONE });
    await putDeck(page, 'ada', { enggak: CAT_NO });
    await page.reload();
    await deckBox(page, 'ilang').check();
    await playFirst(page);
    await expectTextOnly(page);
    await expect(page.locator('img')).toHaveCount(0);
    await expectLogged(errors, '404'); // by the browser itself
    await button(page, 'udahan').click();
    await goOn(page, 'balik');

    await settle(page);
    await deckBox(page, 'ada').check();
    let text = await playFirst(page);
    for (let n = 0; n < 2; n++) {
      if (n > 0) text = await nextCard(page);
      if (text === 'enggak') await expectPlaying(page, CAT_NO);
      else await expectTextOnly(page);
    }
    expect(giphy.lookups.map(({ searchParams }) => searchParams.get('ids'))).toEqual([GONE.media.id, CAT_NO.media.id]);
  });

  test('a lookup that fails leaves the cards as text', async ({ page, klipy, errors }) => {
    klipy.items = 'error';
    await openDeck(page, TWO);
    await playFirst(page);
    await expectTextOnly(page);
    await nextCard(page);
    await expectTextOnly(page);
    await expect(page.locator('img')).toHaveCount(0);
    // The browser writes each of these to the console by itself.
    expect(errors.filter((error) => !error.includes('500'))).toEqual([]);
    errors.length = 0;
  });

  test('a lookup that fails is not sent again for every card', async ({ page, klipy, errors }) => {
    klipy.items = 'error';
    await openDeck(page, EIGHT);
    await openSettings(page);
    // Without covers the round is over before the provider may be asked again.
    await page.getByRole('checkbox', { name: 'jeda antar kartu', exact: true }).uncheck();
    await playFirst(page);
    for (let n = 1; n < 8; n++) {
      await answer(page);
      await expectPhase(page, 'kartu');
      await expectTextOnly(page);
    }
    await answer(page);
    await expectTotals(page, 8, 0, 0);
    expect(klipy.lookups.length).toBe(1);
    await expectLogged(errors, '500');
  });

  test.describe('once a provider whose lookup failed is back', () => {
    const TWENTY: Cards = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `kartu ${i}`,
        { ...ORANGE, media: { ...ORANGE.media, id: `${2000 + i}` } },
      ]),
    );
    const ids = Object.values(TWENTY).map((gif) => gif?.media.id ?? '');
    const askedFor = (url: URL | undefined) => url?.searchParams.get('ids')?.split(',') ?? [];

    /** Plays the round to its first card, with a lookup that failed. The provider is well again from then on. */
    async function failFirst(page: Page, klipy: Klipy, errors: string[]) {
      klipy.items = 'error';
      await openDeck(page, TWENTY);
      await playFirst(page);
      await expectTextOnly(page);
      expect(klipy.lookups.length).toBe(1);
      await expectLogged(errors, '500');
      klipy.items = 'any';
    }

    test('a card that comes up asks for the rest of the round with its own', async ({ page, klipy, errors }) => {
      await failFirst(page, klipy, errors);
      // A card takes about 4 of the 30 seconds.
      for (let n = 0; n < 6; n++) {
        await nextCard(page);
        await expectTextOnly(page);
      }
      expect(klipy.lookups.length).toBe(1);
      await page.clock.runFor(10_000);
      const text = await nextCard(page);
      await expectPlaying(page, { ...ORANGE, media: gifOf(TWENTY, text).media });
      for (let n = 0; n < 12; n++) {
        await nextCard(page);
        await expectPlaying(page, ORANGE);
      }
      await answer(page);
      await expectTotals(page, 20, 0, 0);
      expect(klipy.lookups.length).toBe(2);
      expect(askedFor(klipy.lookups[1])).toHaveLength(13); // 20 without the 7 that came up before
      expect(askedFor(klipy.lookups[1])).toContain(gifOf(TWENTY, text).media.id);
    });

    for (const again of ['main lagi', 'yang belom ketebak aja']) {
      test(`${again} asks for the whole round before its first card`, async ({ page, klipy, errors }) => {
        await failFirst(page, klipy, errors);
        await button(page, 'udahan').click();
        await expectTotals(page, 0, 0, 0);
        await page.clock.runFor(30_000);
        expect(klipy.lookups.length).toBe(1);
        const videos = watchVideos(page);
        await goOn(page, again);
        await expectPhase(page, 'siap');
        await expect.poll(() => klipy.lookups.length).toBe(2);
        expect(askedFor(klipy.lookups[1]).toSorted()).toEqual(ids.toSorted());
        // The clips of the first cards get their head start as well.
        await expect.poll(() => videos.map((request) => request.resourceType())).toEqual(['fetch']);
        await tapReady(page);
        await passCountdown(page);
        await expectPlaying(page, ORANGE);
        expect(klipy.lookups.length).toBe(2);
      });
    }
  });

  test('a clip that does not start in time makes way for the image', async ({ page }) => {
    const held = await holdVideos(page);
    await openDeck(page, { kucing: ORANGE });
    await playFirst(page);
    await expect.poll(() => held.has(ORANGE.video)).toBe(true);
    await page.clock.runFor(2900);
    await expectTextOnly(page);
    await expect(image(page)).toHaveCount(0);
    await page.clock.runFor(100);
    await expect(image(page)).toHaveAttribute('src', ORANGE.image);
    await expectBeside(page, image(page));
    await expect(video(page)).not.toHaveAttribute('src');
  });

  test('a clip the browser interrupts makes way for the image', async ({ page }) => {
    await openDeck(page, { kucing: ORANGE });
    await refusePlays(page, 'AbortError');
    await playFirst(page);
    await expect(image(page)).toHaveAttribute('src', ORANGE.image);
    await expectBeside(page, image(page));
  });

  test('a clip that breaks on the way makes way for the image, and the text stays put', async ({ page }) => {
    const shares = await watchShares(page);
    let show = () => {};
    const shown = new Promise<void>((resolve) => (show = resolve));
    await page.route(ORANGE.image, async (route) => {
      await shown;
      await route.fallback();
    });
    await openDeck(page, { kucing: ORANGE });
    await playFirst(page);
    await expectPlaying(page, ORANGE);
    await video(page).dispatchEvent('error');
    await expect(place(page)).toHaveCSS('opacity', '0');
    await expect(image(page)).toHaveCount(1);
    const before = (await shares()).length;
    await expect.poll(async () => (await shares()).length).toBeGreaterThan(before + 10);
    show();
    await expectDrawn(image(page));
    await expectBeside(page, image(page));
    expect(changes(await shares())).toHaveLength(1);
  });

  test.describe('where a video plays only after a tap', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const later = window.setTimeout.bind(window); // from before the clock of the test takes its place
        let tapped = false;
        for (const type of ['click', 'keydown']) {
          window.addEventListener(
            type,
            () => {
              tapped = true;
              later(() => (tapped = false), 0);
            },
            true,
          );
        }
        const unlocked = new WeakSet<HTMLMediaElement>();
        const { play, load } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function () {
          if (tapped) unlocked.add(this);
          return unlocked.has(this) ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError'));
        };
        HTMLMediaElement.prototype.load = function () {
          if (tapped) unlocked.add(this);
          load.call(this);
        };
      });
    });

    /** From `siap` to the first card with the phone on the forehead, and nothing touched. */
    async function poseToCard(page: Page): Promise<string> {
      await expectPhase(page, 'siap');
      for (let n = 0; n < 40; n++) {
        await page.evaluate((angles) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', angles)), {
          alpha: 0,
          ...landscapeAngles(10),
        });
        await page.clock.runFor(25);
      }
      return passCountdown(page);
    }

    test('the tap on mulai is enough, and so is the one on main lagi', async ({ page }) => {
      await openDeck(page, TWO);
      await goOn(page, 'mulai');
      await expectPlaying(page, gifOf(TWO, await poseToCard(page)));
      await button(page, 'udahan').click();
      await goOn(page, 'main lagi');
      await expectPlaying(page, gifOf(TWO, await poseToCard(page)));
    });

    test('main lagi unlocks by itself', async ({ page }) => {
      await openDeck(page, TWO);
      await playFirst(page);
      await button(page, 'udahan').click();
      await expectTotals(page, 0, 0, 0);
      const taps = await page.evaluateHandle(() => {
        const plays: boolean[] = [];
        const { play } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function () {
          plays.push(this.hasAttribute('src'));
          return play.call(this);
        };
        return plays;
      });
      await goOn(page, 'main lagi');
      await expectPhase(page, 'siap');
      expect(await taps.jsonValue()).toEqual([false]);
    });
  });

  test('offline a GIF card plays as text', async ({ page, context, klipy }) => {
    const asked = watchVideos(page);
    await openDeck(page, TWO);
    await context.setOffline(true);
    await playFirst(page);
    await expectTextOnly(page);
    await nextCard(page);
    await expectTextOnly(page);
    await expect(page.locator('img')).toHaveCount(0);
    await answer(page);
    await expectTotals(page, 2, 0, 0);
    expect(klipy.lookups.length).toBe(0);
    expect(asked.length).toBe(0);
  });

  test('a clip that comes after its card has gone changes nothing on the next one', async ({ page }) => {
    const held = await holdVideos(page);
    await openDeck(page, TWO);
    const first = gifOf(TWO, await playFirst(page));
    await expect.poll(() => held.has(first.video)).toBe(true);
    const second = gifOf(TWO, await nextCard(page));
    await expect.poll(() => held.has(second.video)).toBe(true);
    await expectTextOnly(page);

    // The browser may have given the first request up by now, and then there is nothing left to answer.
    await held.get(first.video)?.fallback().catch(() => {});
    await page.evaluate(() => fetch('/favicon.svg').then((response) => response.text()));
    await expectTextOnly(page);
    await expect(video(page)).toHaveAttribute('src', second.video);

    await release(held, second);
    await expectPlaying(page, second);
    await expectBeside(page, video(page));
  });

  test('one video lasts for every session, and lets go of each clip', async ({ page }) => {
    await openDeck(page, TWO);
    await openSettings(page);
    await answerSwitch(page).check();
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    const element = await video(page).elementHandle();
    if (!element) throw new Error('no video');
    const isSame = () => video(page).evaluate((node, before) => node === before, element);
    const isIdle = () => element.evaluate((node) => (node as HTMLVideoElement).paused && !node.hasAttribute('src'));
    async function expectIdle(phase: string) {
      await expectPhase(page, phase);
      expect(await isSame()).toBe(true);
      await expect.poll(isIdle).toBe(true);
      await expect(place(page)).toHaveCSS('opacity', '0');
      await expect(video(page)).toHaveCSS('pointer-events', 'none');
      await expect(video(page)).not.toHaveCSS('display', 'none');
    }
    for (let n = 0; n < 2; n++) {
      await expectIdle('siap');
      await tapReady(page);
      await expectIdle('hitung');
      const gif = gifOf(TWO, await passCountdown(page));
      await expectPlaying(page, gif);
      await button(page, 'benar').click();
      await expectIdle('kilas');
      await page.clock.runFor(KILAS);
      await expectPhase(page, 'jawaban');
      await expectPlaying(page, gif);
      expect(await isSame()).toBe(true);
      if (n === 0) await stage(page).click();
    }
    await stage(page).click();
    await expectTotals(page, 2, 0, 0);
    expect(await isIdle()).toBe(true);
    expect(await element.evaluate((node) => node.isConnected)).toBe(true);

    await goOn(page, 'main lagi');
    await expectIdle('siap');
    await goOn(page, 'udahan');
    await goOn(page, 'balik');
    await goOn(page, 'mulai');
    await expectIdle('siap');
  });

  test('taps unlock the video before a clip plays', async ({ page }) => {
    await page.addInitScript(() => {
      const plays: { tapped: boolean; src: string | null; resolved: boolean }[] = [];
      Reflect.set(window, 'plays', plays);
      let tapped = false;
      for (const type of ['click', 'keydown']) {
        window.addEventListener(type, () => (tapped = true), true);
        // Runs after the handlers of the stage, and only what came inside the tap itself counts.
        window.addEventListener(type, () => queueMicrotask(() => (tapped = false)));
      }
      const { play } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        const call = { tapped, src: this.getAttribute('src'), resolved: false };
        plays.push(call);
        const playing = play.call(this);
        playing.then(
          () => (call.resolved = true),
          () => {},
        );
        return playing;
      };
    });
    await openDeck(page, TWO);
    const gif = gifOf(TWO, await playFirst(page));
    await expectPlaying(page, gif);
    expect(await page.evaluate(() => Reflect.get(window, 'plays'))).toEqual([
      { tapped: true, src: null, resolved: false }, // mulai
      { tapped: true, src: null, resolved: false }, // the stage
      { tapped: false, src: gif.video, resolved: true },
    ]);
    // A key press unlocks as well.
    await page.keyboard.press('ArrowDown');
    await page.clock.runFor(KILAS);
    await passCover(page);
    await expect(place(page)).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expectTotals(page, 1, 0, 0);
  });

  test('a clip runs again when the page is back in sight, or makes way for the image', async ({ page }) => {
    await openDeck(page, { kucing: ORANGE });
    await playFirst(page);
    await expectPlaying(page, ORANGE);
    // The event alone: a page that is really hidden puts the card away.
    const comeIntoSight = () =>
      page.evaluate(() => {
        document.querySelector('video')?.pause();
        document.dispatchEvent(new Event('visibilitychange'));
      });
    await comeIntoSight();
    await expectPlaying(page, ORANGE);
    await expectBeside(page, video(page));

    await refusePlays(page, 'NotAllowedError');
    await comeIntoSight();
    await expect(image(page)).toHaveAttribute('src', ORANGE.image);
    await expectBeside(page, image(page));
    await expect(place(page)).toHaveCSS('opacity', '0');
  });

  test('the recap names the provider only when a GIF came up', async ({ page }) => {
    const cards = { kucing: ORANGE, polos: null };
    await openDeck(page, cards);
    const line = page.getByText('GIF dari KLIPY', { exact: true });
    await goOn(page, 'mulai');
    // Which card comes first is a matter of luck, so rounds of one card go on until each has.
    const seen = new Set<string>();
    while (seen.size < 2) {
      await expectPhase(page, 'siap');
      await tapReady(page);
      const text = await passCountdown(page);
      seen.add(text);
      await button(page, 'udahan').click();
      await expectTotals(page, 0, 0, 0);
      await expect(line).toHaveCount(text === 'kucing' ? 1 : 0);
      await expect(mark(page)).toHaveCount(0);
      await goOn(page, 'main lagi');
    }
  });

  test('a clip is asked for ahead of its card', async ({ page }) => {
    const asked = watchVideos(page);
    await openDeck(page, { kucing: ORANGE });
    await goOn(page, 'mulai');
    await expect.poll(() => asked.map((request) => request.resourceType())).toEqual(['fetch']);
    await (await asked[0].response())?.finished();
    await tapReady(page);
    await passCountdown(page);
    await expectPlaying(page, ORANGE);
    // An answer from a stub never reaches the browser's cache, so here the video asks once more.
    expect(asked.length).toBeLessThanOrEqual(2);
  });
});
