import { type BrowserContext, type Page, expect } from '@playwright/test';
import {
  allowDeckSaves,
  button,
  cardCount,
  deckBox,
  goOn,
  makeDeck,
  newCard,
  openSettings,
  pickAndStart,
  readCard,
  refuseDeckSaves,
  stage,
  test,
} from './play-support';

const WORKER = '**/sw.js';
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

async function waitForControl(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

// The first visit gets a worker of an earlier version, as if the site was deployed again since.
async function visitBeforeDeploy(page: Page, context: BrowserContext, path = '/') {
  await context.route(WORKER, async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/^const VERSION = '.*';$/m, "const VERSION = 'earlier';");
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.goto(path);
  await waitForControl(page);
  expect(await cacheNames(page)).toContain('hub-earlier');
  await context.unroute(WORKER);
}

// The mark is lost with the document, so it tells whether the page was loaded again.
const mark = (page: Page) => page.evaluate(() => Reflect.set(window, 'marked', true));

async function expectReloaded(page: Page) {
  await page.waitForFunction(() => document.readyState === 'complete' && !Reflect.has(window, 'marked'));
}

const isMarked = (page: Page) => page.evaluate(() => Reflect.has(window, 'marked'));

// The page comes back to the front, which makes it look for a new version.
const comeBack = (page: Page) =>
  page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));

// Polled from here: `waitForFunction` takes the promise itself for the answer.
async function expectWaiting(page: Page) {
  await expect
    .poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting)))
    .toBe(true);
}

/** The page was loaded again by itself, and the new version is the only one left. */
async function expectUpdated(page: Page) {
  await expectReloaded(page);
  await expect
    .poll(async () => (await cacheNames(page)).filter((name) => name.startsWith('hub-')))
    .toEqual([expect.not.stringMatching(/^hub-earlier$/)]);
}

// Call before the page is opened.
async function countLoads(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads')) + 1));
  });
  return () => page.evaluate(() => Number(sessionStorage.getItem('loads')));
}

// A round is going on, with a new version waiting for its end.
async function playBeforeUpdate(page: Page, context: BrowserContext) {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await pickAndStart(page);
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
}

const recap = (page: Page) => page.getByRole('heading', { level: 1, name: 'rekap', exact: true });
const receiving = (page: Page) => page.getByRole('heading', { level: 1, name: 'masukin deck', exact: true });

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

test('a first visit is not loaded again when its worker takes control', async ({ page }) => {
  const loads = await countLoads(page);
  await page.goto('/jidatan/');
  await waitForControl(page);
  await comeBack(page);
  await page.waitForTimeout(1000);
  expect(await loads()).toBe(1);
});

test('the hub takes a new version by itself', async ({ page, context }) => {
  await visitBeforeDeploy(page, context);
  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('games');
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('the setup takes a new version by itself, and keeps what is stored', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu', 'dua']);
  await button(page, 'selesai').click();
  await deckBox(page, /Jajan Mulu/).check();
  await openSettings(page);
  await page.getByRole('group', { name: 'waktu per kartu', exact: true }).getByRole('radio', { name: '30 detik' }).check();
  await page.getByRole('checkbox', { name: 'suara', exact: true }).uncheck();

  await mark(page);
  await comeBack(page);
  await expectUpdated(page);
  await expect(button(page, 'mulai')).toBeEnabled();
  await expect(button(page, 'muat ulang')).toHaveCount(0);
  await expect(deckBox(page, /^deck /)).toBeChecked();
  await expect(page.getByRole('list', { name: 'deck lu', exact: true })).toContainText('2 kartu');
  await expect(deckBox(page, /Jajan Mulu/)).toBeChecked();
  await expect(page.locator('summary')).toContainText('30 detik');
  await expect(page.locator('summary')).toContainText('suara mati');
});

test('a round is not interrupted, and the new version comes right after it', async ({ page, context }) => {
  await playBeforeUpdate(page, context);
  await stage(page).click();
  await expect(page.locator('[data-phase="kartu"]')).toBeVisible({ timeout: 10_000 });
  await readCard(page);
  await comeBack(page);
  await button(page, 'udahan').click();
  await expect(recap(page)).toBeVisible();
  await expectWaiting(page);
  expect(await isMarked(page)).toBe(true);

  await goOn(page, 'balik');
  await expectUpdated(page);
  await expect(button(page, 'mulai')).toBeVisible();
});

test('another tab that takes the new version leaves a round alone', async ({ page, context }) => {
  await playBeforeUpdate(page, context);

  // This one loads with the new version waiting, so it runs it at once.
  const other = await context.newPage();
  const loads = await countLoads(other);
  await other.goto('/');
  await expect.poll(() => loads().catch(() => 0)).toBe(2);
  await expect.poll(() => cacheNames(page)).not.toContain('hub-earlier');

  await expect(stage(page)).toBeVisible();
  await button(page, 'udahan').click();
  await expect(recap(page)).toBeVisible();
  expect(await isMarked(page)).toBe(true);
  await goOn(page, 'balik');
  await expectUpdated(page);
  expect(await loads()).toBe(2);
});

test('a link that is opened with a new version waiting is not lost', async ({ page, context }) => {
  await playBeforeUpdate(page, context);
  const other = await context.newPage();
  await other.goto('/jidatan/#d=1abc');
  await expect.poll(() => cacheNames(page)).not.toContain('hub-earlier');
  await expect(receiving(other)).toBeVisible();
  await expect(other.getByRole('alert')).toContainText('linknya rusak atau kepotong.');
});

test('an open editor is not interrupted, and what was typed is kept', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu']);
  await newCard(page).fill('dua');
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
  await comeBack(page);
  await expect(newCard(page)).toHaveValue('dua');
  expect(await isMarked(page)).toBe(true);

  await button(page, 'selesai').click();
  await expectUpdated(page);
  await expect(deckBox(page, /^deck /)).toBeChecked();
  await expect(cardCount(page, 2)).toBeVisible();
});

test('a deck that could not be saved holds the new version up until it is', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await makeDeck(page, ['satu']);
  await refuseDeckSaves(page);
  await newCard(page).fill('dua');
  await button(page, 'selesai').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
  await expect(cardCount(page, 2)).toBeVisible();
  expect(await isMarked(page)).toBe(true);

  await allowDeckSaves(page);
  await page.getByRole('button', { name: /^ubah deck / }).click();
  await newCard(page).fill('tiga');
  await goOn(page, 'selesai');
  await expectUpdated(page);
  await expect(cardCount(page, 3)).toBeVisible();
});

test('a link of a later version brings the new version, and is still in the address', async ({ page, context }) => {
  await visitBeforeDeploy(page, context);
  const loads = await countLoads(page);
  await page.goto('/jidatan/#d=2abc0');
  await expect.poll(() => loads().catch(() => 0)).toBe(2);
  await expectUpdated(page);
  await expect(receiving(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#d=2abc0');
});

test('a pasted link of a later version opens after the reload it brings', async ({ page, context }) => {
  await visitBeforeDeploy(page, context, '/jidatan/');
  await button(page, 'masukin deck').click();
  await page.getByRole('textbox', { name: 'tempel link deck', exact: true }).fill('nih https://x.test/jidatan/#d=2abc0 cobain');
  await mark(page);
  await comeBack(page);
  await expectWaiting(page);
  expect(await isMarked(page)).toBe(true); // a typed link is not thrown away

  await button(page, 'buka').click();
  await expectUpdated(page);
  await expect(receiving(page)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('link ini dari versi game yang lebih baru.');
  expect(new URL(page.url()).hash).toBe('#d=2abc0');
});
