import { type Page, expect } from '@playwright/test';
import { guarded as test } from './play-support';

test('the hub is served with the security headers', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  expect(headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['permissions-policy']).toContain('camera=()');
  // Games read device motion, so these two must stay allowed.
  expect(headers['permissions-policy']).not.toContain('accelerometer');
  expect(headers['permissions-policy']).not.toContain('gyroscope');
});

test('how long a browser keeps a file, also the answer that there is none', async ({ request }) => {
  const asset = (await (await request.get('/')).text()).match(/\/_astro\/[^"]+/)?.[0] ?? '';
  const kept = async (path: string) => {
    const res = await request.get(path);
    return [res.status(), res.headers()['cache-control']];
  };
  expect(await kept(asset)).toEqual([200, 'public, max-age=3600']);
  expect(await kept('/_astro/gone.js')).toEqual([404, 'public, max-age=3600']);
  expect(await kept('/preset-img/jajan-mulu/bakso-c2615043.webp')).toEqual([200, 'public, max-age=31536000, immutable']);
});

const KLIPY = ['https://static.klipy.com', 'https://static1.klipy.com', 'https://static2.klipy.com'];
const GIPHY = ['media', 'media0', 'media1', 'media2', 'media3', 'media4', 'i'].map((name) => `https://${name}.giphy.com`);
const WIKI_IMAGES = ['https://upload.wikimedia.org', 'https://thumb.wikimedia.org'];
const APIS = [
  'https://api.klipy.com',
  'https://api.giphy.com',
  'https://id.wikipedia.org',
  'https://en.wikipedia.org',
  'https://commons.wikimedia.org',
];

/** Everything a page may load or send, apart from its scripts and styles. */
const POLICY = {
  'default-src': ["'none'"],
  'font-src': ["'self'"],
  'img-src': ["'self'", 'blob:', ...KLIPY, ...GIPHY, ...WIKI_IMAGES],
  'media-src': [...KLIPY, ...GIPHY],
  'connect-src': ["'self'", ...APIS, ...KLIPY, ...GIPHY, ...WIKI_IMAGES],
  'manifest-src': ["'self'"],
  'worker-src': ["'self'"],
  'child-src': ["'self'"],
  'frame-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

async function policyOf(page: Page): Promise<Record<string, string[]>> {
  const policies = page.locator('head meta[http-equiv="content-security-policy"]');
  await expect(policies).toHaveCount(1);
  const text = (await policies.getAttribute('content')) ?? '';
  const directives = text.split(';').map((directive) => directive.split(/\s+/).filter(Boolean));
  return Object.fromEntries(directives.filter(({ length }) => length > 0).map(([name, ...sources]) => [name, sources]));
}

for (const path of ['/', '/jidatan/', '/kredit/', '/privasi/', '/nope/']) {
  test(`${path} may only load and send what the site needs`, async ({ page }) => {
    await page.goto(path);
    const { 'script-src': scripts, 'style-src': styles, ...rest } = await policyOf(page);
    const sorted = (policy: Record<string, string[]>) =>
      Object.fromEntries(Object.entries(policy).map(([name, sources]) => [name, [...sources].sort()]));
    expect(sorted(rest)).toEqual(sorted(POLICY));
    for (const sources of [scripts, styles]) {
      expect(sources).toContain("'self'");
      expect(sources.filter((source) => source !== "'self'" && !/^'sha256-[\w+/]{43}='$/.test(source))).toEqual([]);
    }
  });

  test(`${path} refuses a script and a request that are not the site's`, async ({ page, violations }) => {
    // Answered here, so that nothing would leave the machine if it were not refused.
    await page.route('https://example.com/**', (route) =>
      route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: 'halo' }),
    );
    await page.goto(path);
    const got = await page.evaluate(async () => {
      const script = document.createElement('script');
      script.textContent = 'window.injected = true';
      document.body.append(script);
      const holder = document.createElement('div');
      holder.innerHTML = '<b onclick="window.injected = true"></b>';
      document.body.append(holder);
      holder.querySelector('b')?.click();
      const answer = await fetch('https://example.com/').then(
        (response) => response.text(),
        () => null,
      );
      return { injected: Reflect.has(window, 'injected'), answer };
    });
    expect(got).toEqual({ injected: false, answer: null });
    await expect
      .poll(() => violations)
      .toEqual([
        expect.stringContaining('script-src-elem inline'),
        expect.stringContaining('script-src-attr inline'),
        expect.stringContaining('connect-src https://example.com'),
      ]);
    violations.length = 0;
  });
}
