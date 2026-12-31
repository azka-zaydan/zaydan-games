import { type BrowserContext, type Page, expect } from '@playwright/test';
import photos from '../../src/presets/photos.json' with { type: 'json' };
import {
  addPlayers,
  allowDeckSaves,
  button,
  cardCount,
  cardsChoice,
  centreOf,
  deckBox,
  fragmentOf,
  goOn,
  holdSensors,
  makeDeck,
  namedSwitch,
  newCard,
  openSettings,
  pickAndStart,
  readCard,
  refuseDeckSaves,
  slowDeckSaves,
  settle,
  stage,
  test,
} from './play-support';

const WORKER = '**/sw.js';
const PAGES = /^https?:\/\/[^/]+(\/|\/jidatan\/)$/; // as the worker and the browser ask for them
const POLICY = /<meta http-equiv="content-security-policy"[^>]*>/;
const BUILD = /(<meta name="build" content=")[^"]*/;
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

async function waitForControl(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

// The first visit gets a worker of an earlier version, as if the site was deployed again since.
async function visitBeforeDeploy(page: Page, context: BrowserContext, path = '/', policy = true) {
  await context.route(WORKER, async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/^const VERSION = '.*';$/m, "const VERSION = 'earlier';");
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  // The pages of that version, which its worker keeps.
  await context.route(PAGES, async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(BUILD, '$1earlier');
    await route.fulfill({ response, body: policy ? html : html.replace(POLICY, '') });
  });
  await page.goto(path);
  await waitForControl(page);
  expect(await cacheNames(page)).toContain('hub-earlier');
  await context.unroute(WORKER);
  await context.unroute(PAGES);
}

const build = (page: Page) => page.locator('meta[name="build"]').getAttribute('content');

// The mark is lost with the document, so it tells whether the page was loaded again.
const mark = (page: Page) => page.evaluate(() => Reflect.set(window, 'marked', true));

async function expectReloaded(page: Page) {
  await page.waitForFunction(() => document.readyState === 'complete' && !Reflect.has(window, 'marked'));
}

const isMarked = (page: Page) => page.evaluate(() => Reflect.has(window, 'marked'));

// The page comes back to the front, which makes it look for a new version.
const comeBack = (page: Page) =>
  page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));

// Polled from here: `waitForFunction` takes the promise itself for the answer.
async function expectWaiting(page: Page) {
  await expect
    .poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting)))
    .toBe(true);
}

/** A new version is waiting, and goes on waiting. */
async function expectHeldUp(page: Page) {
  await expectWaiting(page);
  await comeBack(page);
  await page.waitForTimeout(300);
  await expectWaiting(page);
  expect(await isMarked(page)).toBe(true);
}

/** The page was loaded again by itself, and the new version is the only one left. */
async function expectUpdated(page: Page) {
  await expectReloaded(page);
  await expect
    .poll(async () => (await cacheNames(page)).filter((name) => name.startsWith('hub-')))
    .toEqual([expect.not.stringMatching(/^hub-earlier$/)]);
}

// Call before the page is opened.
async function countLoads(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads')) + 1));
  });
  return () => page.evaluate(() => Number(sessionStorage.getItem('loads')));
}

// A round is going on, with a new version waiting for its end.
async function playBeforeUpdate(page: Page, context: BrowserContext) {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await pickAndStart(page);
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
}

const recap = (page: Page) => page.getByRole('heading', { level: 1, name: 'rekap', exact: true });
const receiving = (page: Page) => page.getByRole('heading', { level: 1, name: 'masukin deck', exact: true });

test('old caches go', async ({ page, context, errors }) => {
  // On the context: a page's own routes do not see the request for its worker.
  await context.route(WORKER, (route) => route.abort());
  await page.goto('/');
  await page.evaluate(async () => {
    for (const name of ['hub-old', 'preset-img-v1']) {
      await (await caches.open(name)).put('/entry', new Response('kept'));
    }
  });
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations())).toEqual([]);
  // Chromium itself logs the request that was cut off here. Nothing else may be logged.
  await expect.poll(() => errors).toEqual(['An unknown error occurred when fetching the script.']);
  errors.length = 0;

  await context.unroute(WORKER);
  await page.reload();
  await waitForControl(page);
  const names = await cacheNames(page);
  expect(names).not.toContain('hub-old');
  expect(names).toContain('preset-img-v1');
  expect(names.filter((name) => name.startsWith('hub-'))).toHaveLength(1);
});

test('a version from before the pages had a policy gives way, and takes the pictures that were replaced with it', async ({
  page,
  context,
}) => {
  const [current] = Object.keys(photos).map((file) => `/preset-img/${file}`);
  const policies = page.locator('meta[http-equiv="content-security-policy"]');
  const pictures = () =>
    page.evaluate(async () =>
      (await (await caches.open('preset-img-v1')).keys()).map(({ url }) => new URL(url).pathname).sort(),
    );
  await visitBeforeDeploy(page, context, '/', false);
  await expect(policies).toHaveCount(0);
  await page.evaluate(async (paths) => {
    const cache = await caches.open('preset-img-v1');
    // A picture is kept with what its answer depends on.
    for (const path of paths) await cache.put(path, new Response('kept', { headers: { Vary: 'Accept' } }));
  }, [current, '/preset-img/jajan-mulu/bakso-00000000.webp']);
  expect(await pictures()).toHaveLength(2);

  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  await expect(policies).toHaveCount(1);
  expect(await pictures()).toEqual([current]);
});

test('a first visit is not loaded again when its worker takes control', async ({ page }) => {
  const loads = await countLoads(page);
  await page.goto('/jidatan/');
  await waitForControl(page);
  await comeBack(page);
  await page.waitForTimeout(1000);
  expect(await loads()).toBe(1);
});

test('the hub takes a new version by itself', async ({ page, context }) => {
  await visitBeforeDeploy(page, context);
  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('the setup takes a new version by itself, and keeps what is stored', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu', 'dua']);
  await button(page, 'selesai').click();
  await settle(page);
  await deckBox(page, /Jajan Mulu/).check();
  await openSettings(page);
  await page.getByRole('group', { name: 'waktu per kartu', exact: true }).getByRole('radio', { name: '30 detik' }).check();
  await page.getByRole('checkbox', { name: 'suara', exact: true }).uncheck();

  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  await expect(button(page, 'mulai')).toBeEnabled();
  await expect(button(page, 'muat ulang')).toHaveCount(0);
  await expect(deckBox(page, /^deck /)).toBeChecked();
  await expect(page.getByRole('list', { name: 'deck lu', exact: true })).toContainText('2 kartu');
  await expect(deckBox(page, /Jajan Mulu/)).toBeChecked();
  await expect(page.locator('summary')).toContainText('30 detik');
  await expect(page.locator('summary')).toContainText('suara mati');
});

test('a round is not interrupted, and the new version comes right after it', async ({ page, context }) => {
  await playBeforeUpdate(page, context);
  await stage(page).click();
  await expect(page.locator('[data-phase="kartu"]')).toBeVisible({ timeout: 10_000 });
  await readCard(page);
  await comeBack(page);
  await button(page, 'udahan').click();
  await expect(recap(page)).toBeVisible();
  await expectWaiting(page);
  expect(await isMarked(page)).toBe(true);

  await goOn(page, 'balik');
  await expectUpdated(page);
  await expect(button(page, 'mulai')).toBeVisible();
});

test('another tab that takes the new version leaves a round alone', async ({ page, context }) => {
  await playBeforeUpdate(page, context);

  // This one loads with the new version waiting, so it runs it at once.
  const other = await context.newPage();
  const loads = await countLoads(other);
  await other.goto('/');
  await expect.poll(() => loads().catch(() => 0)).toBe(2);
  await expect.poll(() => cacheNames(page)).not.toContain('hub-earlier');

  await expect(stage(page)).toBeVisible();
  await button(page, 'udahan').click();
  await expect(recap(page)).toBeVisible();
  expect(await isMarked(page)).toBe(true);
  await goOn(page, 'balik');
  await expectUpdated(page);
  expect(await loads()).toBe(2);
});

// Opened with a new version waiting, a page either hears of that version first and takes it, or first finds the link in
// its address, which it does not leave for a reload. Which one it is depends on how fast the browser is.
test.describe('a link that is opened with a new version waiting', () => {
  async function expectLink(page: Page) {
    await expect(receiving(page)).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('linknya rusak atau kepotong.');
  }

  test('is not lost when the page takes that version first', async ({ page, context }) => {
    await playBeforeUpdate(page, context);
    const other = await context.newPage();
    // The game does not start before the new version is in charge.
    await other.addInitScript(() => {
      const define = customElements.define.bind(customElements);
      customElements.define = async (...args) => {
        while ((await navigator.serviceWorker.getRegistration())?.waiting) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        define(...args);
      };
    });
    await other.goto('/jidatan/#d=1abc');
    await expect.poll(() => cacheNames(page)).not.toContain('hub-earlier');
    await expectLink(other);
  });

  test('holds that version up when the page finds the link first', async ({ page, context }) => {
    await playBeforeUpdate(page, context);
    const other = await context.newPage();
    // The page does not hear of any version before the link is on the screen.
    await other.addInitScript(() => {
      const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = async (...args) => {
        while (document.querySelector('h1')?.textContent !== 'masukin deck') {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return register(...args);
      };
    });
    await other.goto('/jidatan/#d=1abc');
    await expectLink(other);
    await mark(other);
    await expectHeldUp(other);
    await expectLink(other);
    expect(await cacheNames(page)).toContain('hub-earlier');

    await goOn(other, 'balik');
    await expectUpdated(other);
    expect(await isMarked(page)).toBe(true); // the round in the other tab goes on
  });
});

test('an open editor is not interrupted, and what was typed is kept', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu']);
  await newCard(page).fill('dua');
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
  await comeBack(page);
  await expect(newCard(page)).toHaveValue('dua');
  expect(await isMarked(page)).toBe(true);

  await slowDeckSaves(page);
  await button(page, 'selesai').click();
  await expectUpdated(page);
  await expect(deckBox(page, /^deck /)).toBeChecked();
  await expect(cardCount(page, 2)).toBeVisible();
});

test('a deck that could not be saved holds the new version up until it is', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu']);
  await refuseDeckSaves(page);
  await newCard(page).fill('dua');
  await button(page, 'selesai').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
  await expect(cardCount(page, 2)).toBeVisible();
  expect(await isMarked(page)).toBe(true);

  await allowDeckSaves(page);
  await page.getByRole('button', { name: /^ubah deck / }).click();
  await newCard(page).fill('tiga');
  await goOn(page, 'selesai');
  await expectUpdated(page);
  await expect(cardCount(page, 3)).toBeVisible();
});

test('a link of a later version brings the new version, and is still in the address', async ({ page, context }) => {
  await visitBeforeDeploy(page, context);
  const loads = await countLoads(page);
  await page.goto('/jidatan/#d=2abc0');
  await expect.poll(() => loads().catch(() => 0)).toBe(2);
  await expectUpdated(page);
  await expect(receiving(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#d=2abc0');
});

test('a pasted link of a later version opens after the reload it brings', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await button(page, 'masukin deck').click();
  await page.getByRole('textbox', { name: 'tempel link deck', exact: true }).fill('nih https://x.test/jidatan/#d=2abc0 cobain');
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
  expect(await isMarked(page)).toBe(true); // a typed link is not thrown away

  await button(page, 'buka').click();
  await expectUpdated(page);
  await expect(receiving(page)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('link ini dari versi game yang lebih baru.');
  expect(new URL(page.url()).hash).toBe('#d=2abc0');
});

test('nothing can be started once the reload is under way', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await deckBox(page, /Jajan Mulu/).check();
  await expect(button(page, 'mulai')).toBeEnabled();
  await page.setViewportSize({ width: 1280, height: 2000 }); // both buttons are on the screen
  const targets = [await centreOf(button(page, 'mulai')), await centreOf(button(page, 'bikin deck'))];
  // The browser holds input of a test back while a page is on its way, so the old page taps by itself: on whatever a
  // finger would hit there. What came of it is kept for the page after it.
  await page.evaluate((points) => {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const seen = { taps: 0, hits: 0, focused: 0, left: false };
      setInterval(() => {
        for (const [x, y] of points) {
          const hit = document.elementFromPoint(x, y)?.closest('button');
          seen.taps += 1;
          if (hit) seen.hits += 1;
          hit?.click();
        }
        for (const target of document.querySelectorAll('button')) {
          target.focus();
          if (document.activeElement === target) seen.focused += 1;
        }
        if (document.querySelector('[data-phase]') || !document.querySelector('.action-bar .btn-main')) seen.left = true;
        sessionStorage.setItem('seen', JSON.stringify(seen));
      }, 20);
    });
  }, targets);
  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  const seen = await page.evaluate(() => JSON.parse(sessionStorage.getItem('seen') ?? '{}'));
  expect(seen.taps).toBeGreaterThan(2);
  expect(seen).toMatchObject({ hits: 0, focused: 0, left: false });
});

test('a link that comes while the reload is under way is still there after it', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await page.evaluate(() => {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      setTimeout(() => {
        location.hash = '#d=1abc';
        sessionStorage.setItem('came', 'yes');
      }, 50);
    });
  });
  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  expect(await page.evaluate(() => sessionStorage.getItem('came'))).toBe('yes');
  await expect(receiving(page)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('linknya rusak atau kepotong.');
});

/** Has the reload for the next version take 13 seconds to come. Tells how often the page was asked for. */
async function stallReload(page: Page, context: BrowserContext): Promise<() => number> {
  // The new worker does not find the page in its cache, so it asks the network, which takes 13 seconds.
  await page.evaluate(() => {
    navigator.serviceWorker.addEventListener('controllerchange', async () => {
      for (const name of await caches.keys()) await (await caches.open(name)).delete('/jidatan/');
    });
  });
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
  let asked = 0; // the first time is for the cache
  await context.route('**/jidatan/', async (route) => {
    asked += 1;
    if (asked > 1) await new Promise((resolve) => setTimeout(resolve, 13_000));
    await route.continue().catch(() => {}); // it was given up
  });
  return () => asked;
}

test('a reload that does not come gives the page back, and does not come later either', async ({ page, context }) => {
  test.setTimeout(60_000); // it waits for the reload, and then for what would come of it
  await visitBeforeDeploy(page, context, '/jidatan/');
  await deckBox(page, /Jajan Mulu/).check();
  await page.evaluate(() => {
    const changes: [inert: boolean, at: number][] = [];
    Reflect.set(window, 'changes', changes);
    new MutationObserver(() => changes.push([document.body.inert, performance.now()])).observe(document.body, {
      attributeFilter: ['inert'],
    });
  });
  const asked = await stallReload(page, context);
  await mark(page);
  await comeBack(page);
  await page.waitForFunction(() => Reflect.get(window, 'changes')?.length === 2, null, { timeout: 20_000 });
  const [[frozen, from], [thawed, until]] = await page.evaluate(() => Reflect.get(window, 'changes'));
  expect(asked()).toBe(2);
  expect([frozen, thawed]).toEqual([true, false]);
  expect(until - from).toBeGreaterThan(9900);
  expect(until - from).toBeLessThan(12_000);

  await button(page, 'mulai').click();
  await expect(stage(page)).toBeVisible();
  await page.waitForTimeout(6000); // the page that was on its way would be here by now
  await expect(stage(page)).toBeVisible();
  await goOn(page, 'udahan');
  await goOn(page, 'balik');
  await expect(button(page, 'mulai')).toBeEnabled();
  await page.waitForTimeout(500);
  expect(await isMarked(page)).toBe(true); // the next try waits out the minute
});

test('a link that came during a reload that does not come is opened when the page is given back', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await stallReload(page, context);
  await page.evaluate(() => {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      setTimeout(() => {
        location.hash = '#d=1abc';
      }, 50);
    });
  });
  await mark(page);
  await comeBack(page);
  await expect(receiving(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('alert')).toContainText('linknya rusak atau kepotong.');
  expect(await isMarked(page)).toBe(true);
  expect(new URL(page.url()).hash).toBe('');
});

test.describe('a page of an earlier version than its worker', () => {
  // The worker answers for the first `times` pages with one of the version before it. That is what a page gets that is
  // on its way while another one brings the new worker.
  async function visitWithStalePages(page: Page, context: BrowserContext, times: number) {
    await context.route(WORKER, async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      const body = source.replace('event.respondWith(navigation(request, url.pathname));', 'event.respondWith(stale(request, url));');
      expect(body).not.toBe(source);
      const stale = `
let given = 0;
async function stale(request, url) {
  const response = await navigation(request, url.pathname);
  if (given++ >= ${times}) return response;
  const html = (await response.text()).replace(${BUILD}, '$1earlier');
  return new Response(html, { headers: { 'content-type': 'text/html' } });
}`;
      await route.fulfill({ response, body: body + stale });
    });
    await page.goto('/jidatan/');
    await waitForControl(page);
  }

  test('is loaded again by itself', async ({ page, context }) => {
    await visitWithStalePages(page, context, 1);
    const current = await build(page);
    const loads = await countLoads(page);
    await page.goto('/jidatan/?a=1#d=1abc'); // the query makes it another page than the one that is open
    await expect.poll(() => loads().catch(() => 0)).toBe(2);
    expect(await build(page)).toBe(current);
    await expect(receiving(page)).toBeVisible();
  });

  test('is not loaded over and over when that does not help', async ({ page, context }) => {
    await visitWithStalePages(page, context, 100);
    const loads = await countLoads(page);
    await page.goto('/jidatan/');
    await expect.poll(() => loads().catch(() => 0)).toBe(2);
    await expect(button(page, 'mulai')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(await loads()).toBe(2);
    expect(await build(page)).toBe('earlier');
  });
});

// Ani and Budi write three cards each, from the first handing over to the last screen of the writing.
async function writeRound(page: Page) {
  const secret = page.getByRole('textbox', { name: 'kartu buat ditebak yang lain', exact: true });
  for (const name of ['Ani', 'Budi']) {
    await goOn(page, `gua ${name}, mulai nulis`);
    for (const n of [1, 2, 3]) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name}, kartu ${n} dari 3`);
      await secret.fill(`${name} ${n}`);
      await secret.press('Enter');
    }
  }
}

test('a round that could not be kept holds the new version up, and its line stays', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await openSettings(page);
  await namedSwitch(page).check();
  await goOn(page, 'lanjut');
  await addPlayers(page, ['Ani', 'Budi']);
  await cardsChoice(page, '3 kartu').check();
  await goOn(page, 'lanjut');
  await writeRound(page);
  await goOn(page, 'mulai');
  await goOn(page, 'udahan');
  await expect(recap(page)).toBeVisible();
  await refuseDeckSaves(page);
  await button(page, 'simpen jadi deck').click();
  const failure = page.getByRole('alert').filter({ hasText: 'perubahan terakhir gagal kesimpen di perangkat ini.' });
  await expect(failure).toBeVisible();
  await mark(page);
  await comeBack(page);
  await goOn(page, 'balik');
  await expectHeldUp(page);
  await expect(failure).toBeVisible();

  await allowDeckSaves(page);
  await page.getByRole('button', { name: /^simpen permainan terakhir/ }).click();
  await expectUpdated(page);
  await expect(page.getByRole('button', { name: /^ubah main / })).toBeVisible();
});

test('a round that is kept after all does not hold the new version up when the writing after it is called off', async ({
  page,
  context,
}) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await openSettings(page);
  await namedSwitch(page).check();
  await goOn(page, 'lanjut');
  await addPlayers(page, ['Ani', 'Budi']);
  await cardsChoice(page, '3 kartu').check();
  await goOn(page, 'lanjut');
  await writeRound(page);
  await goOn(page, 'mulai');
  await goOn(page, 'udahan');
  await expect(recap(page)).toBeVisible();
  await refuseDeckSaves(page);
  await button(page, 'simpen jadi deck').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await goOn(page, 'balik');
  await mark(page);
  await comeBack(page);
  await expectHeldUp(page);

  await allowDeckSaves(page);
  await deckBox(page, /^permainan terakhir/).check();
  await goOn(page, 'lanjut');
  await goOn(page, 'lanjut');
  await writeRound(page);
  await button(page, 'batal').click();
  await goOn(page, 'balik');
  await expectUpdated(page);
  await expect(page.getByRole('button', { name: /^ubah main / })).toBeVisible();
});

test('a received deck is not interrupted, neither on its preview nor while it is saved', async ({ page, context }) => {
  await visitBeforeDeploy(page, context);
  await context.route(WORKER, (route) => route.abort()); // not yet
  await page.goto(`/jidatan/${await fragmentOf({ name: 'kiriman', style: 'jelasin', cards: [{ text: 'cilok' }] })}`);
  await expect(page.getByRole('heading', { level: 1, name: 'deck kiriman', exact: true })).toBeVisible();
  await context.unroute(WORKER);
  await mark(page);
  await comeBack(page);
  await expectHeldUp(page);

  await slowDeckSaves(page);
  await button(page, 'simpen deck ini').click();
  await expectHeldUp(page);
  await expect(button(page, 'balik ke deck')).toBeVisible();
  await expectHeldUp(page);
  await goOn(page, 'balik ke deck');
  await expectUpdated(page);
  await expect(deckBox(page, 'kiriman')).toBeChecked();
});

test('the question about keeping the storage is not interrupted', async ({ page, context }) => {
  await page.addInitScript(() => {
    navigator.storage.persist = () => new Promise((resolve) => Reflect.set(window, 'answer', () => resolve(true)));
  });
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await mark(page);
  await comeBack(page);
  await expectHeldUp(page);
  await page.evaluate(() => Reflect.get(window, 'answer')());
  await expectUpdated(page);
  await expect(cardCount(page, 1)).toBeVisible();
});

test('the question about the sensors is not interrupted', async ({ page, context }) => {
  const allow = await holdSensors(page);
  await visitBeforeDeploy(page, context, '/jidatan/');
  await deckBox(page, /Jajan Mulu/).check();
  await button(page, 'mulai').click();
  await mark(page);
  await comeBack(page);
  await expectHeldUp(page);
  await allow();
  await expect(stage(page)).toBeVisible();
  await goOn(page, 'udahan');
  await goOn(page, 'balik');
  await expectUpdated(page);
});
