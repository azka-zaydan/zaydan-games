import { expect, test } from '@playwright/test';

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

test('unknown path shows the 404 page with status 404', async ({ page }) => {
  const res = await page.goto('/nope/');
  expect(res?.status()).toBe(404);
  await expect(page.getByText('halaman ini gak ada')).toBeVisible();
});

test('no horizontal scroll at 320, 768 and 1280 wide', async ({ page }) => {
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `width ${width}`).toBeLessThanOrEqual(0);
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
  for (const path of ['/', '/jidatan/']) {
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
