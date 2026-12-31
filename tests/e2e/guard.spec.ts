import { type BrowserContext, expect } from '@playwright/test';
import { guarded as test } from './play-support';

const HOSTS = [
  'api.klipy.com',
  'static.klipy.com',
  'static2.klipy.com',
  'api.giphy.com',
  'media0.giphy.com',
  'i.giphy.com',
  'id.wikipedia.org',
  'en.wikipedia.org',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
];

/** Asks each host from a page. Offline, so that nothing would leave the machine if it were not stopped. */
async function askAll(context: BrowserContext, home: string) {
  const page = await context.newPage();
  await page.goto(home);
  await context.setOffline(true);
  await page.evaluate(async (hosts) => {
    for (const host of hosts) await fetch(`https://${host}/`, { mode: 'no-cors' }).catch(() => {});
  }, HOSTS);
}

const origins = HOSTS.map((host) => `https://${host}`);

test('a request to a GIF provider or a wiki is stopped and counted', async ({ context, strays }) => {
  await askAll(context, '/');
  expect(strays).toEqual(origins);
  strays.length = 0;
});

test('also from a context that a test makes for itself', async ({ browser, baseURL, strays }) => {
  const context = await browser.newContext();
  await askAll(context, baseURL ?? '');
  await context.close();
  expect(strays).toEqual(origins);
  strays.length = 0;
});

test('but not one that the test answers', async ({ page, context, strays }) => {
  await context.route('https://api.klipy.com/', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: 'halo' }),
  );
  await page.goto('/');
  await context.setOffline(true);
  expect(await page.evaluate(() => fetch('https://api.klipy.com/').then((response) => response.text()))).toBe('halo');
  expect(strays).toEqual([]);
});

test('what the policy of a page refuses is counted, also in a context that a test makes for itself', async ({
  browser,
  page,
  baseURL,
  violations,
}) => {
  const context = await browser.newContext();
  for (const one of [page, await context.newPage()]) {
    // Answered here, so that nothing would leave the machine if it were not refused.
    await one.route('https://outside.test/**', (route) => route.fulfill({ body: '' }));
    await one.goto(baseURL ?? '');
    await one.evaluate(() => fetch('https://outside.test/a?key=1', { mode: 'no-cors' }).catch(() => {}));
  }
  await expect.poll(() => violations).toEqual(Array(2).fill('/: connect-src https://outside.test'));
  await context.close();
  violations.length = 0;
});
