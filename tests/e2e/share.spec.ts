import { type Page, expect } from '@playwright/test';
import { findLinkData } from '../../src/core/share/link';
import { addPhotoCard, button, cardCount, makeDeck, newCard, noise, openNewDeck, openSetup, test } from './play-support';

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
  const SEND_FAILED = 'gagal ngirim dari sini. pake "salin link" aja.';

  // The sheet stays open until the test answers for it. What is shared and what is copied is written down.
  async function stubShare(page: Page) {
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      const copies: string[] = [];
      Object.assign(window, { shared, copies });
      navigator.clipboard.writeText = async (text) => void copies.push(text);
      Reflect.set(navigator, 'share', (data: unknown) => {
        shared.push(data);
        return new Promise<void>((resolve, reject) => {
          const answer = (error: string | null) => (error === null ? resolve() : reject(new DOMException('refused', error)));
          Reflect.set(window, 'answerSheet', answer);
        });
      });
    });
  }

  /** Closes the sheet that was opened last, with the name of an error or without one. Resolves once the page has dealt with it. */
  const answerSheet = (page: Page, error: string | null) =>
    page.evaluate(async (name) => {
      Reflect.get(window, 'answerSheet')(name);
      // A message comes after everything the answer set off. No timer: the clock of the page stands still.
      await new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = resolve;
        port2.postMessage(null);
      });
    }, error);

  const listOf = (page: Page, name: 'shared' | 'copies') =>
    page.evaluate((key): unknown[] => Reflect.get(window, key), name);

  async function expectSilence(page: Page) {
    expect(await panel(page).getByRole('status').textContent()).toMatch(/^\s*$/);
    expect(await panel(page).getByRole('alert').count()).toBe(0);
    expect(await listOf(page, 'copies')).toEqual([]);
  }

  test('sends the link and nothing else', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, null);
    const shared = await listOf(page, 'shared');
    const url = String(Reflect.get(Object(shared[0]), 'url'));
    expect(shared).toEqual([{ url }]);
    expectLink(page, url);
    await expectSilence(page);
  });

  test('says nothing when the sheet is closed', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, 'AbortError');
    await expectSilence(page);
  });

  test('says when the sheet does not work, and copies nothing by itself', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, 'NotAllowedError');
    await expect(panel(page).getByRole('alert')).toHaveText(SEND_FAILED);
    expect(await listOf(page, 'copies')).toEqual([]);
    await expect(button(page, 'kirim link')).toBeFocused();

    // The line goes once the link got out in the other way.
    await button(page, 'salin link').click();
    await expect(panel(page).getByRole('status')).toHaveText('link kesalin');
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
    expect(await listOf(page, 'copies')).toHaveLength(1);
  });

  test('sends again while the first sheet never came to an end', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await button(page, 'kirim link').click();
    expect(await listOf(page, 'shared')).toHaveLength(2);
    await answerSheet(page, null);
    await expectSilence(page);
  });

  test('a sheet that fails after the panel was closed changes nothing', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await button(page, 'tutup').click();
    await expect(heading(page)).toHaveCount(0);
    await answerSheet(page, 'NotAllowedError');
    expect(await listOf(page, 'copies')).toEqual([]);
    await expect(page.getByText(SEND_FAILED)).toHaveCount(0);
    await expect(button(page, 'bagiin')).toBeFocused();
  });

  // Some browsers do not focus a tapped button: the field loses the focus to nothing, or keeps it.
  for (const [what, blurs] of [
    ['loses the focus to nothing', true],
    ['keeps the focus', false],
  ] as const) {
    test(`saves a new name on a tap in the panel when its field ${what}`, async ({ page }) => {
      await stubShare(page);
      await openPanel(page);
      const name = page.getByRole('textbox', { name: 'nama deck', exact: true });
      for (const [turn, target] of ['salin link', 'kirim link'].entries()) {
        await name.fill(`jajan ${turn}`);
        await button(page, target).evaluate(async (node, leaves) => {
          node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          if (leaves && document.activeElement instanceof HTMLElement) document.activeElement.blur();
          await Promise.resolve(); // the page is drawn again before the click of a real tap
          if (node instanceof HTMLElement) node.click();
        }, blurs);
        await expect(heading(page)).toHaveCount(0);
        await expect(button(page, 'bagiin')).toBeFocused();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(`jajan ${turn}`);
        await button(page, 'bagiin').click();
        await expect(button(page, 'salin link')).toBeVisible();
      }
      expect(await listOf(page, 'copies')).toEqual([]);
      expect(await listOf(page, 'shared')).toEqual([]);
    });
  }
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
  await addPhotoCard(page, 'kucing');
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'bagiin').click();
  await expect(
    panel(page).getByText('1 foto dari galeri gak ikut di link. kalo mau fotonya ikut, kirim sebagai file.', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).locator('img')).toHaveCount(0);
});

test('warns about a long link', async ({ page }) => {
  await openPanel(page, noise(40, 50));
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
