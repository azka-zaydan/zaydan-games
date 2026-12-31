import { type Page, expect } from '@playwright/test';
import { guarded as test } from './play-support';

const SITE = 'https://games.zaydan.tech';
const HUB_CARD = ['/og/default.png', 'game browser buat nongkrong. buka, langsung main.'] as const;
const GAME_CARD = ['/og/jidatan.png', 'taro HP di jidat. temen kasih clue, lu nebak.'] as const;

const PAGES = [
  ['/', 'zaydan games', HUB_CARD],
  ['/kredit/', 'kredit foto', HUB_CARD],
  ['/privasi/', 'privasi', HUB_CARD],
  ['/jidatan/', 'Jidatan', GAME_CARD],
] as const;

/** Every tag a chat app may read, in the order of the page: its name and what it says. */
const tagsOf = (page: Page) =>
  page.locator('meta[property^="og:"], meta[name^="twitter:"]').evaluateAll((tags) =>
    tags.map((tag): [string | null, string | null] => [
      tag.getAttribute('property') ?? tag.getAttribute('name'),
      tag.getAttribute('content'),
    ]),
  );

for (const [path, title, [image, alt]] of PAGES) {
  test(`a shared link to ${path} has a card`, async ({ page }) => {
    await page.goto(path);
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(await tagsOf(page)).toEqual([
      ['og:type', 'website'],
      ['og:site_name', 'zaydan games'],
      ['og:title', title],
      ['og:description', description],
      ['og:url', SITE + path],
      ['og:image', SITE + image],
      ['og:image:width', '1200'],
      ['og:image:height', '630'],
      ['og:image:alt', alt],
      ['og:locale', 'id_ID'],
      ['twitter:card', 'summary_large_image'],
    ]);
  });
}

test('the 404 page has the card of the hub', async ({ page }) => {
  await page.goto('/nope/');
  const tags = new Map(await tagsOf(page));
  expect(tags.get('og:image')).toBe(SITE + HUB_CARD[0]);
  expect(tags.get('og:url')).toMatch(/^https:\/\/games\.zaydan\.tech\/404/);
  expect(tags.size).toBe(11);
});

for (const [path] of [HUB_CARD, GAME_CARD]) {
  test(`${path} is a picture of the size the pages say, and light`, async ({ request }) => {
    const res = await request.get(path);
    expect(res.ok()).toBe(true);
    expect(res.headers()['content-type']).toBe('image/png');
    const bytes = await res.body();
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
    // The header of a PNG begins with its width and its height.
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(bytes.length).toBeLessThan(300_000);
  });
}
