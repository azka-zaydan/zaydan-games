import { type BrowserContext, type Page, expect } from '@playwright/test';
import type { Card, Deck } from '../../src/core/deck/types';
import { PRESETS } from '../../src/presets';
import { SETTLE, button, card, expectPhase, guarded as test, makeDeck, settle, stage, tapReady } from './play-support';

async function waitForControl(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

// The server answers any unknown path with a 404, so a fetch that is not in the precache
// only rejects when the worker's own network is cut.
async function goOffline(page: Page, context: BrowserContext) {
  await context.setOffline(true);
  const reachedNetwork = await page.evaluate(() =>
    fetch(`/not-precached-${Date.now()}`, { cache: 'no-store' }).then(
      () => true,
      () => false,
    ),
  );
  expect(reachedNetwork, 'the service worker can still reach the server').toBe(false);
}

// Call after goOffline, so that the failing probe in there is not counted.
function watchFailures(page: Page) {
  const failures: string[] = [];
  const { origin } = new URL(page.url());
  const counts = (url: string) => url.startsWith(`${origin}/`) && !url.includes('/not-precached-');
  page.on('requestfailed', (request) => {
    if (counts(request.url())) {
      failures.push(`request ${request.url()} ${request.failure()?.errorText}`);
    }
  });
  page.on('pageerror', (error) => failures.push(`page ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const { url } = message.location();
    if (url === '' || counts(url)) failures.push(`console ${url} ${message.text()}`);
  });
  return failures;
}

// Visible text survives a missing asset, so also wait for every subresource and check the CSS.
async function expectStyled(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg, `stylesheet on ${page.url()}`).toBe('rgb(244, 244, 240)');
}

test('after one visit the hub and game page load offline', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  await expectStyled(page);
  await page.goto('/jidatan/');
  await expect(page.getByRole('button', { name: 'mulai' })).toBeVisible();
  await expectStyled(page);
  expect(failures).toEqual([]);
});

test('offline: a path without its trailing slash still shows the page', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.goto('/jidatan');
  await expect(page.getByRole('button', { name: 'mulai' })).toBeVisible();
  await expectStyled(page);
  expect(failures).toEqual([]);
});

test('offline: the credits page opens', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.goto('/kredit/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('kredit foto');
  await expectStyled(page);
  // Some names have letters whose font is not kept for offline use; those show in another font.
  expect(failures.filter((f) => !f.includes('-latin-ext-'))).toEqual([]);
});

test('offline: the privacy page opens', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.goto('/privasi/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('privasi');
  await expectStyled(page);
  expect(failures).toEqual([]);
});

test('offline: a query string does not break the hub', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.goto('/?ref=x');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  await expectStyled(page);
  expect(failures).toEqual([]);
});

test('offline: an unknown path shows the 404 page', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  const res = await page.goto('/nope/');
  expect(res?.status()).toBe(404);
  await expect(page.getByText('halaman ini gak ada')).toBeVisible();
  await expectStyled(page);
  // Chromium logs the 404 status of the document itself; anything else is a lost asset.
  const isDocument404 = (f: string) =>
    f.startsWith(`console ${page.url()} `) && f.includes('status of 404');
  expect(failures.filter((f) => !isDocument404(f))).toEqual([]);
});

test('offline: a card can be played', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.goto('/jidatan/');
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await page.getByRole('button', { name: 'mulai', exact: true }).click();
  await tapReady(page);
  await expect(page.locator('[data-phase="kartu"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-card]')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
  // A picture that was never shown is not kept, so its card plays as text.
  await expect(page.locator('img')).toHaveCount(0);
  // The browser reports each of the deck's pictures it could not fetch. Nothing else may go wrong.
  const { origin } = new URL(page.url());
  const isLostPicture = (f: string) =>
    ['request', 'console'].some((kind) => f.startsWith(`${kind} ${origin}/preset-img/jajan-mulu/`)) && f.includes('net::ERR_');
  expect(failures.filter((f) => !isLostPicture(f))).toEqual([]);
});

const pictured = (deck: Deck) => deck.cards.filter(({ media }) => media?.kind === 'preset');
const [most] = [...PRESETS].sort((a, b) => pictured(b).length - pictured(a).length);

async function startDeck(page: Page, deck: Deck) {
  await page.getByRole('checkbox', { name: deck.name }).check();
  await page.waitForTimeout(SETTLE);
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
  await settle(page);
}

// From the start of a session with `deck` to its first card that has a picture.
async function playToPictured(page: Page, deck: Deck): Promise<Card> {
  await stage(page).click();
  for (;;) {
    await expect(stage(page)).toHaveAttribute('data-phase', 'kartu', { timeout: 10_000 });
    const text = await card(page).innerText();
    const found = pictured(deck).find((one) => one.text === text);
    if (found) return found;
    await button(page, 'benar').click();
    await expect(stage(page)).not.toHaveAttribute('data-phase', 'kartu');
  }
}

interface Sample {
  text: string;
  full: boolean; // the box of the text is as wide as the room for the card
  font: string;
  onFrame: boolean;
}

// Measures the card from now on: with every change to the page, before it is painted, and on every frame.
async function sampleCards(page: Page) {
  await page.evaluate(() => {
    const samples: Sample[] = [];
    Reflect.set(window, 'samples', samples);
    const sample = (onFrame: boolean) => {
      const node = document.querySelector('[data-card]');
      const box = node?.parentElement;
      const room = box?.parentElement;
      if (!node || !box || !room) return;
      const full = Math.abs(box.getBoundingClientRect().width - room.getBoundingClientRect().width) < 1;
      samples.push({ text: node.textContent, full, font: getComputedStyle(node).fontSize, onFrame });
    };
    new MutationObserver(() => sample(false)).observe(document.body, { subtree: true, childList: true, attributes: true });
    const everyFrame = () => {
      sample(true);
      requestAnimationFrame(everyFrame);
    };
    requestAnimationFrame(everyFrame);
  });
}

test('offline: a card whose picture cannot be had keeps all the room for its text', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const refused: string[] = [];
  page.on('requestfailed', (request) => {
    if (request.resourceType() === 'image') refused.push(new URL(request.url()).pathname);
  });
  await page.goto('/jidatan/');
  await startDeck(page, most);
  await sampleCards(page);
  const { text, media } = await playToPictured(page, most);
  await page.waitForTimeout(500);
  await expectPhase(page, 'kartu');

  const all = await page.evaluate(() => Reflect.get(window, 'samples') as Sample[]);
  const samples = all.filter((sample) => sample.text === text);
  expect(samples.length).toBeGreaterThan(10);
  expect(samples.filter(({ full }) => !full)).toEqual([]);
  // Between two frames the size is still being searched for.
  const fonts = samples.filter(({ onFrame }) => onFrame).map(({ font }) => font);
  expect(fonts.length).toBeGreaterThan(5);
  expect(new Set(fonts).size, 'sizes of the text').toBe(1);
  // The stage did try the picture.
  expect(refused).toEqual([`/preset-img/${media?.kind === 'preset' ? media.file : ''}`]);
});

// A host may say that its answer depends on what was asked for, and the head start asks in another way than an image does.
for (const vary of [null, 'Accept']) {
  test(`offline: a built-in picture shows once a session asked for it, with Vary: ${vary}`, async ({ page, context }) => {
    await waitForControl(page);
    await page.goto('/jidatan/');
    await startDeck(page, most);
    const kept = () => page.evaluate(async () => (await (await caches.open('preset-img-v1')).keys()).length);
    await expect.poll(kept, { timeout: 15_000 }).toBe(pictured(most).length);
    if (vary !== null) {
      await page.evaluate(async (value) => {
        const cache = await caches.open('preset-img-v1');
        for (const request of await cache.keys()) {
          const answer = await cache.match(request);
          if (!answer) throw new Error(`not kept: ${request.url}`);
          const headers = new Headers(answer.headers);
          headers.set('Vary', value);
          await cache.put(request, new Response(await answer.blob(), { headers }));
        }
      }, vary);
    }
    // Or the browser's own cache could answer in place of the worker's.
    const devtools = await context.newCDPSession(page);
    await devtools.send('Network.clearBrowserCache');

    await goOffline(page, context);
    const failures = watchFailures(page);
    await page.reload();
    await startDeck(page, most);
    await playToPictured(page, most);
    const picture = stage(page).locator('img');
    await expect(picture).toBeVisible();
    expect(await picture.evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0))).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });
}

test('offline: a deck can be made, played and found again', async ({ page, context }) => {
  const cards = ['nasi uduk', 'pak rt'];
  const ownRows = page.getByRole('list', { name: 'deck lu', exact: true }).getByRole('listitem');
  await waitForControl(page);
  await goOffline(page, context);
  const failures = watchFailures(page);
  await page.goto('/jidatan/');
  await makeDeck(page, cards);
  await button(page, 'selesai').click();
  await expect(ownRows.getByRole('checkbox')).toBeChecked();
  await page.waitForTimeout(SETTLE);
  await button(page, 'mulai').click();
  await tapReady(page);
  await expect(stage(page)).toHaveAttribute('data-phase', 'kartu', { timeout: 10_000 });
  await expect(card(page)).not.toBeEmpty();
  expect(cards).toContain(await card(page).innerText());

  await page.reload();
  await expect(ownRows).toHaveCount(1);
  await expect(ownRows).toContainText('2 kartu');
  await expectStyled(page);
  expect(failures).toEqual([]);
});

test('only one hub cache exists after install', async ({ page }) => {
  await waitForControl(page);
  const names = await page.evaluate(() => caches.keys());
  expect(names.filter((n) => n.startsWith('hub-'))).toHaveLength(1);
});

// cache.addAll fails on a non-2xx answer, and a redirected response cannot answer a navigation.
test('every precached URL is served directly with status 200', async ({ request, baseURL }) => {
  const source = await (await request.get('/sw.js')).text();
  const list = source.match(/^const URLS = (\[.*\]);$/m)?.[1];
  expect(list, 'URL list in /sw.js').toBeDefined();
  const urls: string[] = JSON.parse(list!);
  expect(urls).toContain('/');
  expect(urls).toContain('/kredit/');
  expect(urls).toContain('/privasi/');
  // Too much to fetch up front: each is kept once it was shown.
  expect(urls.filter((url) => url.startsWith('/preset-img/'))).toEqual([]);
  // The system asks for the large icons when the site is installed; the licenses are only read online.
  expect(urls.filter((url) => url.endsWith('-512.png') || url === '/licenses.txt')).toEqual([]);
  // Only a chat app asks for these.
  expect(urls.filter((url) => url.startsWith('/og/'))).toEqual([]);
  for (const url of urls) {
    const res = await fetch(new URL(url, baseURL));
    expect({ url, status: res.status, redirected: res.redirected }).toEqual({
      url,
      status: 200,
      redirected: false,
    });
  }
});
