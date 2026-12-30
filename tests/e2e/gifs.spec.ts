import { readFile } from 'node:fs/promises';
import { type BrowserContext, type Locator, type Page, type Route, expect } from '@playwright/test';
import { DB_NAME, STORES } from '../../src/data/db';
import klipyItems from './fixtures/klipy-items.json' with { type: 'json' };
import klipySearch from './fixtures/klipy-search.json' with { type: 'json' };
import { boxOf, button, cardCount, newCard, openNewDeck, openSetup, test as base } from './play-support';

const TODAY = 'deck 1 Jan 2026'; // the name a new deck gets, by the clock of `openSetup`
const LIMIT = 'jatah pencarian GIF jam ini udah abis. coba lagi nanti.';
const FAILED = 'pencariannya gagal. coba lagi.';
const OFFLINE = 'lagi offline, GIF gak bisa dicari';
const NONE = 'gak nemu GIF buat kata itu';
const FIRST = { kind: 'gif', provider: 'klipy', id: '3891409803962142' }; // "Orange Cat Screaming Loudly"
const NAMES = ['pake GIF Orange Cat Screaming Loudly', 'pake GIF Bleh Cat', 'pake GIF Happy Cat'];
const NAMES_AFTER = NAMES.map((name) => `${name} lagi`);

/** What stands in for KLIPY. The answers can be changed during a test. */
interface Klipy {
  searches: URL[]; // the requests so far, in order
  lookups: URL[];
  search: (route: Route, page: number) => Promise<void>;
  items: 'found' | 'nothing';
}

const withCors = (contentType: string) => ({ 'access-control-allow-origin': '*', 'content-type': contentType });
const reply = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, headers: withCors('application/json'), body: JSON.stringify(body) });

const file = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url));

/** The recorded page of results, and as the second and last one the same GIFs under other IDs and titles. */
function resultsOn(page: number) {
  if (page === 1) return klipySearch;
  const { data } = klipySearch;
  const items = data.data.map((item) => ({ ...item, id: item.id + 1, title: `${item.title} lagi` }));
  return { ...klipySearch, data: { ...data, data: items, current_page: page, has_next: false } };
}

const nothingFound = { ...klipySearch, data: { ...klipySearch.data, data: [], has_next: false } };

/** Answers for KLIPY whatever the key in the path is. Any other request that leaves the site is a stray. */
async function answerKlipy(context: BrowserContext, home: string, klipy: Klipy, strays: string[]) {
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
          return reply(route, klipy.items === 'found' ? klipyItems : { result: true, data: { data: [] } });
        }
      }
      if (origin === 'https://static.klipy.com') {
        if (pathname.endsWith('.webp')) return route.fulfill({ headers: withCors('image/webp'), body: preview });
        if (pathname.endsWith('.jpg')) return route.fulfill({ headers: withCors('image/jpeg'), body: still });
        if (pathname.endsWith('.mp4')) return route.fulfill({ headers: withCors('video/mp4'), body: clip });
      }
      // Without the path, which can hold a key.
      strays.push(origin);
      return route.abort();
    },
  );
}

const test = base.extend<{ klipy: Klipy }>({
  // For every test, so that none reaches the network by leaving it out.
  klipy: [
    async ({ context, baseURL }, use) => {
      const klipy: Klipy = {
        searches: [],
        lookups: [],
        search: (route, page) => reply(route, resultsOn(page)),
        items: 'found',
      };
      const strays: string[] = [];
      await answerKlipy(context, new URL(baseURL ?? '').origin, klipy, strays);
      await use(klipy);
      expect(strays).toEqual([]);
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
const loading = (page: Page) => page.getByRole('status').filter({ hasText: 'lagi nyari' });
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

async function openSearch(page: Page, text = 'kucing') {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill(text);
  await button(page, 'cari GIF').click();
  await expect(query(page)).toBeFocused();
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
  await page.reload();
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

test('nothing is asked before the form is sent, and then once', async ({ page, klipy }) => {
  await openSearch(page);
  await expect(query(page)).toHaveValue('kucing');
  await expect(query(page)).toHaveAttribute('placeholder', 'Search KLIPY');
  await expect(
    page.getByText(
      'kata yang lu cari dikirim ke KLIPY. kartu cuma nyimpen nomor GIF-nya, jadi GIF-nya cuma muncul pas online.',
      { exact: true },
    ),
  ).toBeVisible();
  await query(page).fill('kucing oren');
  expect(klipy.searches).toEqual([]);

  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
  await expect(button(page, 'cari')).toBeFocused();
  expect(klipy.searches.map(({ searchParams }) => Object.fromEntries(searchParams))).toEqual([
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
  expect(klipy.searches).toEqual([]);
});

test('a picked GIF is stored as its number and nothing else', async ({ page, klipy }) => {
  await find(page);
  await picks(page).first().click();
  await expect(query(page)).toHaveCount(0);
  await expect(button(page, 'cari GIF')).toBeFocused();
  await expectDrawn(draftForm(page).locator('img'));
  await expect(inside(draftForm(page), 'hapus GIF')).toBeVisible();
  await expect(inside(draftForm(page), 'hapus foto')).toHaveCount(0);
  expect(klipy.lookups).toEqual([]);

  await button(page, 'selesai').click();
  await expect(button(page, `ubah ${TODAY}`)).toBeVisible();
  await page.reload();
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
  expect(klipy.lookups.map(({ searchParams }) => Object.fromEntries(searchParams))).toEqual([{ ids: FIRST.id }]);
});

test('the same query is not asked for again', async ({ page, klipy }) => {
  await find(page);
  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
  await button(page, 'tutup pencarian GIF').click();
  await expect(query(page)).toHaveCount(0);
  await expect(button(page, 'cari GIF')).toBeFocused();
  await button(page, 'cari GIF').click();
  await button(page, 'cari').click();
  await expectPicks(page, NAMES);
  expect(klipy.searches).toHaveLength(1);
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
  expect(klipy.searches).toEqual([]);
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
  expect(klipy.lookups).toHaveLength(1);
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
  expect(klipy.lookups).toEqual([]);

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
