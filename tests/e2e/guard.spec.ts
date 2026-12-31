import { type BrowserContext, expect } from '@playwright/test';
import { guarded as test, lateEvents, test as strict } from './play-support';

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

test('a refusal that comes at the very end of a test is counted', async ({ page, violations }) => {
  await page.goto('/');
  // Refused only some turns of the page later, when `evaluate` has long answered.
  await page.evaluate(() => {
    const { port1, port2 } = new MessageChannel();
    let turns = 5;
    port1.onmessage = () => {
      if (--turns > 0) port2.postMessage(null);
      else new Image().src = 'https://outside.test/a.png';
    };
    port2.postMessage(null);
  });
  await lateEvents(page.context());
  expect(violations).toEqual(['/: img-src https://outside.test']);
  violations.length = 0;
});

test('the wait for late refusals ends without the pages that are closed or answer nothing', async ({ page, context }) => {
  await page.goto('/');
  const closed = await context.newPage();
  const closing = lateEvents(context);
  await closed.close();
  await closing;
  await page.evaluate(() => {
    setTimeout(() => {
      for (const end = Date.now() + 3000; Date.now() < end; );
    });
  });
  const start = Date.now();
  await lateEvents(context);
  expect(Date.now() - start).toBeLessThan(2000);
});

strict('what is logged keeps the host of an address, and nothing that can hold a key', async ({ page, errors, violations }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    console.error("Connecting to 'https://api.klipy.com/api/v1/rahasia/gifs/search?q=x' failed, (https://user:rahasia@a.test/b).");
    setTimeout(() => {
      throw new Error('no answer from https://api.giphy.com/v1/gifs?api_key=rahasia&ids=1');
    });
    await fetch('https://outside.test/rahasia/a?key=rahasia').catch(() => {});
  });
  // The browser has two lines of its own for what the policy refuses.
  await expect.poll(() => errors).toHaveLength(4);
  const text = errors.join('\n');
  for (const host of ['https://api.klipy.com', 'https://a.test', 'https://api.giphy.com', 'https://outside.test']) {
    expect(text).toContain(host);
  }
  expect(text).not.toContain('rahasia');
  expect(text).not.toContain('user');
  errors.length = 0;
  await lateEvents(page.context());
  violations.length = 0;
});
