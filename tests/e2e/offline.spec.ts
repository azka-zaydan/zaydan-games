import { type BrowserContext, type Page, expect, test } from '@playwright/test';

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

test('after one visit the hub and game page load offline', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  await page.goto('/jidatan/');
  await expect(page.getByText('game ini lagi dibikin. belom bisa dimainin.')).toBeVisible();
});

test('offline: a path without its trailing slash still shows the page', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  await page.goto('/jidatan');
  await expect(page.getByText('game ini lagi dibikin. belom bisa dimainin.')).toBeVisible();
});

test('offline: a query string does not break the hub', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  await page.goto('/?ref=x');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
});

test('offline: an unknown path shows the 404 page', async ({ page, context }) => {
  await waitForControl(page);
  await goOffline(page, context);
  const res = await page.goto('/nope/');
  expect(res?.status()).toBe(404);
  await expect(page.getByText('halaman ini gak ada')).toBeVisible();
});

test('only one hub cache exists after install', async ({ page }) => {
  await waitForControl(page);
  const names = await page.evaluate(() => caches.keys());
  expect(names.filter((n) => n.startsWith('hub-'))).toHaveLength(1);
});
