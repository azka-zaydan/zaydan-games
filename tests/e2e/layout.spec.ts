import { type Locator, type Page, expect } from '@playwright/test';
import {
  SETTLE,
  addPlayers,
  boxOf,
  button,
  cardsChoice,
  deckBox,
  expectTotals,
  goOn,
  makeDeck,
  openPlayers,
  openSetup,
  playerField,
  stage,
  test,
} from './play-support';

const title = (page: Page) => page.getByRole('heading', { level: 1 });

test.describe('at double text size on a phone', () => {
  // What a page zoom of 200 % leaves of 390 by 844.
  const WIDTH = 195;
  test.use({ viewport: { width: WIDTH, height: 422 } });

  // Where the text is, which can reach out of its box. A heading only for screen readers cuts it off, and is its box.
  const inkOf = (target: Locator) =>
    target.evaluate((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      const { x, y, width, height } = (getComputedStyle(node).overflow === 'hidden' ? node : text).getBoundingClientRect();
      return { x, y, width, height };
    });

  async function expectFits(page: Page, left: Locator, main: Locator) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const heading = await inkOf(title(page));
    expect(heading.x).toBeGreaterThanOrEqual(0);
    expect(heading.x + heading.width).toBeLessThanOrEqual(WIDTH);

    const [a, b] = [await inkOf(left), await boxOf(main)];
    const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)} do not overlap`).toBe(true);
    for (const box of [a, b]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(WIDTH);
    }
  }

  test('the setup stays readable', async ({ page }) => {
    await openSetup(page);
    await deckBox(page, /Jajan Mulu/).check();
    const status = page.getByRole('status').filter({ hasText: 'deck' });
    await expectFits(page, status, button(page, 'mulai'));
  });

  test('the players stay readable', async ({ page }) => {
    await openSetup(page);
    await openPlayers(page);
    await cardsChoice(page, 'gak nulis').check();
    await addPlayers(page, ['Ani', 'Budi']);
    await expectFits(page, page.getByRole('status').filter({ hasText: /\S/ }), button(page, 'mulai'));
  });

  test('the editor stays readable', async ({ page }) => {
    await openSetup(page);
    await makeDeck(page, ['cilok']);
    await expectFits(page, page.getByText('kesimpen di perangkat ini'), button(page, 'selesai'));
  });

  test('the install screen stays readable', async ({ page }) => {
    await openSetup(page);
    await page.evaluate(() => {
      const offer = { prompt: () => Promise.resolve(), userChoice: new Promise(() => {}) };
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), offer));
    });
    await button(page, 'bikin deck').click();
    await expectFits(page, button(page, 'lanjut di sini aja'), button(page, 'pasang'));
  });
});

test.describe('a heading that gets the focus from a key', () => {
  async function expectNoRing(page: Page, name: string) {
    await expect(title(page)).toHaveText(name);
    await expect(title(page)).toBeFocused();
    // Without this the ring would be missing for another reason.
    expect(await title(page).evaluate((h1) => h1.matches(':focus-visible'))).toBe(true);
    await expect(title(page)).toHaveCSS('outline-style', 'none');
  }

  test('has no ring on the players and the recap', async ({ page }) => {
    await openSetup(page);
    await openPlayers(page);
    await button(page, 'balik').press('Enter');
    await expect(title(page)).toHaveText('Jidatan');
    await page.clock.runFor(SETTLE);
    await button(page, 'lanjut').press('Enter');
    await expectNoRing(page, 'siapa aja yang main');

    await cardsChoice(page, 'gak nulis').check();
    await addPlayers(page, ['Ani', 'Budi']);
    await expect(playerField(page)).toBeFocused();
    await goOn(page, 'mulai');
    await expect(stage(page)).toBeVisible();
    await page.clock.runFor(SETTLE);
    await button(page, 'udahan').press('Enter');
    await expectTotals(page, 0, 0, 0);
    await expectNoRing(page, 'rekap');
  });

  test('has no ring on the screen that takes a deck in', async ({ page }) => {
    await openSetup(page);
    await button(page, 'masukin deck').press('Enter');
    await expectNoRing(page, 'masukin deck');
    // A control still shows where the focus is.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('textbox')).toBeFocused();
    await expect(page.getByRole('textbox')).toHaveCSS('outline-style', 'solid');
  });
});
