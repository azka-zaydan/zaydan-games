import { type BrowserContext, type Page, expect } from '@playwright/test';
import { button, pickAndStart, readCard, stage, test } from './play-support';

const WORKER = '**/sw.js';
const notice = (page: Page) => page.getByText('versi baru siap.');
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());
const workerInControl = (page: Page) => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);

async function waitForControl(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

// The first visit gets a worker of an earlier version, as if the site was deployed again since. Only that first
// request can be answered here: Chromium sends its later checks for a new worker straight to the server.
async function visitBeforeDeploy(page: Page, context: BrowserContext) {
  await context.route(WORKER, async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/^const VERSION = '.*';$/m, "const VERSION = 'earlier';");
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  await waitForControl(page);
  expect(await cacheNames(page)).toContain('hub-earlier');
}

// The mark is lost with the document, so it tells whether the page was loaded again.
const mark = (page: Page) => page.evaluate(() => Reflect.set(window, 'marked', true));

async function expectReloaded(page: Page) {
  await page.waitForFunction(() => document.readyState === 'complete' && !Reflect.has(window, 'marked'));
}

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

test('the hub offers a new worker, and muat ulang hands the page to it', async ({ page }) => {
  await page.goto('/');
  await waitForControl(page);
  await expect(notice(page)).toHaveCount(0);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js?next=1', { scope: '/' });
  });
  await expect(notice(page)).toBeVisible();
  expect(await workerInControl(page)).toMatch(/\/sw\.js$/);

  await mark(page);
  await button(page, 'muat ulang').click();
  await expectReloaded(page);
  expect(await workerInControl(page)).toMatch(/\/sw\.js\?next=1$/);
});

test('the notice shows on the hub and the setup, and nowhere in a session', async ({ page, context }) => {
  await visitBeforeDeploy(page, context);
  await page.reload();
  // Chromium looks for a new worker a moment after the page has loaded.
  await expect(notice(page)).toBeVisible({ timeout: 10_000 });

  await page.goto('/jidatan/');
  await expect(notice(page)).toBeVisible();

  await pickAndStart(page);
  await expect(notice(page)).toHaveCount(0);
  await stage(page).click();
  await expect(page.locator('[data-phase="kartu"]')).toBeVisible({ timeout: 10_000 });
  await readCard(page);
  await expect(notice(page)).toHaveCount(0);
  await button(page, 'udahan').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('rekap');
  await expect(notice(page)).toHaveCount(0);
  await button(page, 'balik').click();
  await expect(notice(page)).toBeVisible();
  // The new worker is still waiting: the old one has not cleaned up after itself.
  expect((await cacheNames(page)).filter((name) => name.startsWith('hub-'))).toHaveLength(2);

  await mark(page);
  await button(page, 'muat ulang').click();
  await expectReloaded(page);
  await expect(button(page, 'mulai')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  const names = await cacheNames(page);
  expect(names).not.toContain('hub-earlier');
  expect(names.filter((name) => name.startsWith('hub-'))).toHaveLength(1);
});
