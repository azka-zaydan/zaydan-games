import { type BrowserContext, type Page, expect, test } from '@playwright/test';
import { SETTLE, button, card, expectPhase, makeDeck, stage } from './play-support';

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
  await page.locator('[data-phase="siap"]').click();
  await expect(page.locator('[data-phase="kartu"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-card]')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
  // A picture that was never shown is not kept, so its card plays as text.
  await expect(page.locator('img')).toHaveCount(0);
  expect(failures.filter((f) => !f.includes('/preset-img/'))).toEqual([]);
});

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
  await expectPhase(page, 'siap');
  await stage(page).click();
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
  // Too much to fetch up front: each is kept once it was shown.
  expect(urls.filter((url) => url.startsWith('/preset-img/'))).toEqual([]);
  for (const url of urls) {
    const res = await fetch(new URL(url, baseURL));
    expect({ url, status: res.status, redirected: res.redirected }).toEqual({
      url,
      status: 200,
      redirected: false,
    });
  }
});
