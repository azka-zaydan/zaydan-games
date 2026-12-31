import { expect } from '@playwright/test';
import { PRESET_CREDITS } from '../../src/presets';
import { guarded as test } from './play-support';

test('hub lists Jidatan and links to it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  const card = page.getByRole('link', { name: /Jidatan/ });
  await expect(card).toContainText('main');
  await card.click();
  await expect(page).toHaveURL(/\/jidatan\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jidatan');
  await expect(page.getByRole('button', { name: 'mulai' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the footer leads to the credits of the built-in pictures', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'kredit foto', exact: true }).click();
  await expect(page).toHaveURL(/\/kredit\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('kredit foto');

  const [first] = PRESET_CREDITS;
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(PRESET_CREDITS.map(({ deck }) => deck.name));
  const [{ card, credit }] = first.lines;
  const line = page.getByRole('list', { name: first.deck.name, exact: true }).getByRole('listitem').first();
  await expect(line).toContainText(card);
  await expect(line).toContainText('via Wikimedia Commons');
  const title = line.getByRole('link', { name: credit.title, exact: true });
  await expect(title).toHaveAttribute('href', /^https:\/\/commons\.wikimedia\.org\//);
  await expect(title).toHaveAttribute('rel', 'noopener noreferrer');

  await page.getByRole('link', { name: 'balik ke games', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  expect(errors).toEqual([]);
});

test('the credits page says where the GIFs come from', async ({ page }) => {
  await page.goto('/kredit/');
  await expect(
    page.getByText(
      'GIF di kartu dateng dari KLIPY dan GIPHY. tiap nyari GIF, dan tiap kartu ber-GIF dimainin, HP lu ngehubungin mereka langsung. game ini gak ada hubungan resmi sama KLIPY atau GIPHY.',
      { exact: true },
    ),
  ).toBeVisible();
  const links = [
    ['kebijakan privasi KLIPY', 'https://klipy.com/support/privacy-policy'],
    ['kebijakan privasi GIPHY', 'https://support.giphy.com/hc/en-us/articles/360032872931-GIPHY-Privacy-Policy'],
  ] as const;
  for (const [name, href] of links) {
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const { width, height } = (await link.boundingBox()) ?? { width: 0, height: 0 };
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  }
});

test('a page is light also where the system asks for dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const path of ['/', '/jidatan/', '/kredit/', '/privasi/', '/nope/']) {
    await page.goto(path);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'only light');
    const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    expect(scheme.split(' ').sort(), path).toEqual(['light', 'only']); // browsers differ in the order
  }
});

test('unknown path shows the 404 page with status 404', async ({ page }) => {
  const res = await page.goto('/nope/');
  expect(res?.status()).toBe(404);
  await expect(page.getByText('halaman ini gak ada')).toBeVisible();
});

test('no horizontal scroll, from a small window to a wide one', async ({ page }) => {
  // The two short ones are what a zoom of 400 % and 300 % leaves of a desktop.
  for (const [width, height] of [[320, 800], [768, 800], [1280, 800], [320, 256], [427, 267]] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ['/', '/kredit/', '/privasi/']) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} at ${width} by ${height}`).toBeLessThanOrEqual(0);
    }
  }
});

test('styles from the production build are applied', async ({ page }) => {
  await page.goto('/');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(244, 244, 240)');
});

test('manifest is served and names the app', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  expect((await res.json()).name).toBe('Zaydan Games');
});

test('every page tells iOS the name and icon to put on the Home Screen', async ({ page, request }) => {
  for (const path of ['/', '/jidatan/', '/kredit/', '/privasi/']) {
    await page.goto(path);
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      'content',
      'Zaydan Games',
    );
    const icon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    const res = await request.get(icon!);
    expect(res.ok(), `${path} ${icon}`).toBe(true);
    expect(res.headers()['content-type']).toBe('image/png');
  }
});

test('pages work with service workers blocked', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  expect(errors).toEqual([]);
  await context.close();
});
