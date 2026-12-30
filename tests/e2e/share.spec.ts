import { type Page, expect } from '@playwright/test';
import sharp from 'sharp';
import { findLinkData } from '../../src/core/share/link';
import { button, cardCount, makeDeck, newCard, openNewDeck, openSetup, test } from './play-support';

const CARDS = ['cilok', 'kuda lumping'];

const heading = (page: Page) => page.getByRole('heading', { name: 'bagiin deck ini', exact: true });
const panel = (page: Page) => page.getByRole('group', { name: 'bagiin deck ini', exact: true });
const linkField = (page: Page) => page.getByRole('textbox', { name: 'link deck', exact: true });

async function openPanel(page: Page, cards: readonly string[] = CARDS) {
  await openSetup(page);
  await makeDeck(page, cards);
  await button(page, 'bagiin').click();
  await expect(heading(page)).toBeFocused();
  await expect(button(page, 'salin link')).toBeVisible();
}

function expectLink(page: Page, link: string) {
  expect(link.startsWith(`${new URL('/jidatan/', page.url()).href}#d=`)).toBe(true);
  expect(link.endsWith('0')).toBe(true);
  expect(findLinkData(link).ok).toBe(true);
}

test('copies a link that holds the deck', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPanel(page);
  await expect(button(page, 'bagiin')).toHaveCount(0);
  await expect(button(page, 'kirim link')).toHaveCount(0); // this browser has no sheet to share with
  await button(page, 'salin link').click();
  await expect(panel(page).getByRole('status')).toHaveText('link kesalin');
  expectLink(page, await page.evaluate(() => navigator.clipboard.readText()));
});

test.describe('with a sheet to share with', () => {
  /** `refusal` is the name of the error the sheet answers with. */
  async function stubShare(page: Page, refusal: string | null = null) {
    await page.addInitScript((name) => {
      const shared: unknown[] = [];
      Reflect.set(window, 'shared', shared);
      Reflect.set(navigator, 'share', async (data: unknown) => {
        shared.push(data);
        if (name !== null) throw new DOMException('refused', name);
      });
    }, refusal);
  }
  const sharedBy = (page: Page) => page.evaluate((): unknown => Reflect.get(window, 'shared'));

  test('sends the link and nothing else', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await button(page, 'kirim link').click();
    const shared = await sharedBy(page);
    const url = Array.isArray(shared) ? String(shared[0].url) : '';
    expect(shared).toEqual([{ url }, { url }]);
    expectLink(page, url);
    await expect(panel(page).getByRole('status')).toHaveText('');
  });

  test('says nothing when the sheet is closed', async ({ page }) => {
    await stubShare(page, 'AbortError');
    await openPanel(page);
    await button(page, 'kirim link').click();
    await expect.poll(() => sharedBy(page)).toHaveLength(1);
    await expect(panel(page).getByRole('status')).toHaveText('');
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
  });

  test('copies the link when the sheet does not work', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await stubShare(page, 'NotAllowedError');
    await openPanel(page);
    await button(page, 'kirim link').click();
    await expect(panel(page).getByRole('status')).toHaveText('link kesalin');
    expectLink(page, await page.evaluate(() => navigator.clipboard.readText()));
  });

  test('copies nothing when the panel was closed before the sheet failed', async ({ page }) => {
    await page.addInitScript(() => {
      const copies: string[] = [];
      Reflect.set(window, 'copies', copies);
      navigator.clipboard.writeText = async (text) => void copies.push(text);
      const failing = new Promise((_, reject) => {
        Reflect.set(window, 'failSheet', () => reject(new DOMException('refused', 'NotAllowedError')));
      });
      Reflect.set(navigator, 'share', () => failing);
    });
    await openPanel(page);
    await button(page, 'kirim link').click();
    await button(page, 'tutup').click();
    await expect(heading(page)).toHaveCount(0);
    const copies = await page.evaluate(async () => {
      Reflect.get(window, 'failSheet')();
      // By a message, since the clock of the page stands still.
      await new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = resolve;
        port2.postMessage(null);
      });
      return Reflect.get(window, 'copies');
    });
    expect(copies).toEqual([]);
    await expect(button(page, 'bagiin')).toBeFocused();
  });
});

test('shows the link to copy by hand when the browser refuses to', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
  });
  await openPanel(page);
  await expect(linkField(page)).toHaveCount(0);
  await button(page, 'salin link').click();
  await expect(panel(page).getByRole('alert')).toHaveText('gak bisa nyalin otomatis. salin sendiri dari kotak ini.');
  await expect(linkField(page)).toBeFocused();
  await expect(linkField(page)).toHaveAttribute('readonly');
  const link = await linkField(page).inputValue();
  expectLink(page, link);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(link);
});

test('says how many photos stay behind', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  const draft = page.getByRole('group', { name: 'kartu baru', exact: true });
  const buffer = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#0a7' } }).jpeg().toBuffer();
  const opening = page.waitForEvent('filechooser');
  await draft.getByRole('button', { name: 'foto dari galeri', exact: true }).click();
  await (await opening).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer });
  await expect(draft.locator('img')).toHaveCount(1);
  await newCard(page).fill('kucing');
  await newCard(page).press('Enter');
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'bagiin').click();
  await expect(
    panel(page).getByText('1 foto dari galeri gak ikut di link. kalo mau fotonya ikut, kirim sebagai file.', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).locator('img')).toHaveCount(0);
});

test('warns about a long link', async ({ page }) => {
  // Forty texts without a pattern that compression could use.
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let state = 1;
  const next = () => letters[(state = (state * 48271) % 2147483647) % letters.length];
  await openPanel(page, Array.from({ length: 40 }, () => Array.from({ length: 50 }, next).join('')));
  await expect(panel(page).getByText(/^linknya panjang \(\d{4} karakter\)\./)).toBeVisible();
});

test('says so when the browser cannot make a link', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'CompressionStream'));
  await openSetup(page);
  await makeDeck(page, CARDS);
  await button(page, 'bagiin').click();
  await expect(panel(page).getByRole('alert')).toHaveText('gagal bikin link di browser ini. kirim sebagai file aja.');
  await expect(panel(page).getByRole('button')).toHaveText(['tutup']);
});

test('is not offered for a deck without cards', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await expect(button(page, 'hapus deck')).toBeVisible();
  await expect(button(page, 'bagiin')).toHaveCount(0);
});

test('closes when the deck changes', async ({ page }) => {
  await openPanel(page);
  await newCard(page).fill('cireng');
  await expect(heading(page)).toBeVisible();
  await newCard(page).press('Enter');
  await expect(cardCount(page, 3)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await expect(newCard(page)).toBeFocused();

  await button(page, 'bagiin').click();
  await page.getByRole('radio', { name: 'peragain', exact: true }).check();
  await expect(heading(page)).toHaveCount(0);

  await button(page, 'intip').click();
  await button(page, 'bagiin').click();
  await button(page, 'hapus kartu cireng').click();
  await expect(cardCount(page, 2)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
});

test('closes when a new name is left for a button in it, and keeps the focus', async ({ page }) => {
  await openPanel(page);
  const name = page.getByRole('textbox', { name: 'nama deck', exact: true });
  await name.fill('jajan');
  await button(page, 'salin link').click({ noWaitAfter: true });
  await expect(heading(page)).toHaveCount(0);
  await expect(button(page, 'bagiin')).toBeFocused();

  // A field outside the panel gets the focus as usual.
  await button(page, 'bagiin').click();
  await name.fill('jajanan');
  await newCard(page).click();
  await expect(heading(page)).toHaveCount(0);
  await expect(newCard(page)).toBeFocused();
});

test('closes with its own button, which gives the focus back', async ({ page }) => {
  await openPanel(page);
  await button(page, 'tutup').click();
  await expect(heading(page)).toHaveCount(0);
  await expect(button(page, 'bagiin')).toBeFocused();
});

test('shows none of the cards', async ({ page }) => {
  await openPanel(page);
  await expect(panel(page)).toContainText('lewat link');
  for (const text of CARDS) await expect(panel(page)).not.toContainText(text);
});
