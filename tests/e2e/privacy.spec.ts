import { type Page, expect } from '@playwright/test';
import { id } from '../../src/i18n/id';
import { boxOf, button, guarded, openSetup, settle, test } from './play-support';

const texts = Object.entries(id).filter(([key]) => key.startsWith('privasi.'));

const OUTSIDE = [
  ['kebijakan privasi KLIPY', 'https://klipy.com/support/privacy-policy'],
  ['kebijakan privasi GIPHY', 'https://support.giphy.com/hc/en-us/articles/360032872931-GIPHY-Privacy-Policy'],
  ['kebijakan privasi Wikimedia', 'https://foundation.wikimedia.org/wiki/Policy:Privacy_policy'],
  ['kebijakan privasi Cloudflare', 'https://www.cloudflare.com/privacypolicy/'],
  ['liat kodenya di GitHub', 'https://github.com/azka-zaydan/zaydan-games'],
] as const;

async function expectOutsideLink(page: Page, name: string, href: string) {
  const link = page.getByRole('link', { name, exact: true });
  await expect(link).toHaveAttribute('href', href);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const { width, height } = await boxOf(link);
  expect(width, name).toBeGreaterThanOrEqual(44);
  expect(height, name).toBeGreaterThanOrEqual(44);
}

test('the privacy page says everything it has to say', async ({ page }) => {
  await page.goto('/privasi/');
  const main = page.getByRole('main');
  await expect(main).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(['privasi']);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'yang tetep di perangkat lu',
    'yang keluar dari perangkat lu',
    'yang gak ada',
    'kebijakan pihak lain',
  ]);
  expect(texts.length).toBeGreaterThan(0);
  for (const [key, text] of texts) await expect(main, key).toContainText(text);
  for (const [name, href] of OUTSIDE) await expectOutsideLink(page, name, href);

  await page.getByRole('link', { name: 'balik ke games', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('the privacy page says who hears of a GIF, in a search and in a round', async ({ page }) => {
  await page.goto('/privasi/');
  const paragraph = page.getByRole('main').getByRole('paragraph').filter({ hasText: /^cari GIF:/ });
  await expect(paragraph).toHaveCount(1);
  for (const words of ['KLIPY', 'GIPHY', /\bmain\b/, /ronde mulai, nomor/, '"intip"']) await expect(paragraph).toContainText(words);
});

test('the privacy page asks nothing of another host', async ({ page, baseURL }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(new URL(request.url()).origin));
  await page.goto('/privasi/');
  await page.waitForLoadState('networkidle');
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter((origin) => origin !== new URL(baseURL ?? '').origin)).toEqual([]);
});

const FROM = [
  ['kredit foto', /\/kredit\/$/],
  ['privasi', /\/privasi\/$/],
] as const;

for (const [name, url] of FROM) {
  test(`the hub leads to ${name}`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  });

  test(`the setup leads to ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openSetup(page);
    const link = page.getByRole('main').getByRole('link', { name, exact: true });
    await link.scrollIntoViewIfNeeded();
    const { width, height } = await boxOf(link);
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  });
}

test('a double tap that leads back to the setup does not go on to another page', async ({ page }) => {
  await openSetup(page);
  await button(page, 'masukin deck').click();
  await settle(page);
  await button(page, 'balik').click();
  const link = page.getByRole('link', { name: 'privasi', exact: true });
  await link.click();
  await expect(page).toHaveURL(/\/jidatan\/$/);
  await settle(page);
  await link.click();
  await expect(page).toHaveURL(/\/privasi\/$/);
});

guarded('the credits page says where the photos of a search come from', async ({ page }) => {
  await page.goto('/kredit/');
  await expect(
    page.getByText(
      'foto yang lu cari sendiri diambil dari Wikipedia dan Wikimedia Commons. kreditnya nempel di kartunya.',
      { exact: true },
    ),
  ).toBeVisible();
  await expectOutsideLink(page, 'kebijakan privasi Wikimedia', 'https://foundation.wikimedia.org/wiki/Policy:Privacy_policy');
});

guarded('the credits name people, not what the catalogue says about them', async ({ page }) => {
  await page.goto('/kredit/');
  const text = await page.getByRole('main').innerText();
  for (const name of ['Fg2', 'Richard Cooke', 'Thomas Hirsch', 'Richard Wheeler', 'TyewongX', 'Coris', 'Peter Trimming']) {
    expect(text).toContain(`oleh ${name}`);
  }
  for (const odd of ['machine-readable', 'talk', 'User:', '(=']) expect(text).not.toContain(odd);
});
