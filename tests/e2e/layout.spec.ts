import { type Locator, type Page, expect } from '@playwright/test';
import {
  CREDITED,
  KILAS,
  SETTLE,
  addPlayers,
  boxOf,
  button,
  cardsChoice,
  deckBox,
  expectTotals,
  fragmentOf,
  goOn,
  makeDeck,
  openPlayers,
  openSetup,
  passCountdown,
  playerField,
  settle,
  stage,
  startNamedSession,
  startSession,
  tapReady,
  test,
} from './play-support';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const bar = (page: Page) => page.locator('.action-bar');
const presets = (page: Page) => page.getByRole('list', { name: 'deck bawaan', exact: true });

for (const [width, height] of [[844, 390], [915, 412]] as const) {
  test(`the hub shows its game on a phone held sideways, ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const name = await boxOf(page.getByRole('heading', { level: 2, name: 'Jidatan', exact: true }));
    expect(name.y).toBeGreaterThanOrEqual(0);
    expect(name.y + name.height).toBeLessThanOrEqual(height);
    // Beside the heading of the page, not under it.
    expect(name.x).toBeGreaterThan((await boxOf(title(page))).x + 200);
  });
}

for (const [width, height] of [[390, 844], [360, 800]] as const) {
  test(`a first visit has decks to pick on the first screen, ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openSetup(page);
    const { y: end } = await boxOf(bar(page));
    for (const index of [0, 1]) {
      const box = await boxOf(presets(page).getByRole('checkbox').nth(index));
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(end);
    }
  });
}

test('own decks come before the built-in ones once there are any', async ({ page }) => {
  await openSetup(page);
  const lists = page.getByRole('heading', { level: 2 });
  await expect(lists).toHaveText(['deck bawaan', 'deck lu']);
  await makeDeck(page, ['cilok']);
  await goOn(page, 'selesai');
  await expect(lists).toHaveText(['deck lu', 'deck bawaan']);
});

test('the counts of own and built-in decks line up on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openSetup(page);
  await makeDeck(page, ['cilok']);
  await goOn(page, 'selesai');
  const own = await boxOf(page.getByRole('list', { name: 'deck lu', exact: true }).getByText('jelasin', { exact: true }));
  const preset = await boxOf(presets(page).getByText('jelasin', { exact: true }).first());
  expect(own.x + own.width).toBeCloseTo(preset.x + preset.width, 0);
});

// The lower one is what is left once the browser's own bars are on screen.
for (const [width, height] of [[844, 390], [844, 292]] as const) {
  test(`the recap shows its first card on a phone held sideways, ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await startSession(page);
    await tapReady(page);
    const text = await passCountdown(page);
    await button(page, 'benar').click();
    await page.clock.runFor(KILAS);
    await button(page, 'udahan').click();
    await expectTotals(page, 1, 0, 0);
    const first = await boxOf(page.getByRole('listitem').filter({ hasText: text, hasNotText: CREDITED }));
    expect(first.y).toBeGreaterThanOrEqual(0);
    expect(first.y + first.height).toBeLessThanOrEqual((await boxOf(bar(page))).y);
  });
}

for (const [width, height] of [[390, 844], [820, 1180]] as const) {
  test(`the recap puts a name ${width < 640 ? 'under' : 'beside'} its card, ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const NAME = 'Maximilianus Wijayaa';
    await startNamedSession(page, [NAME, 'Budi']);
    await tapReady(page);
    const text = await passCountdown(page);
    await button(page, 'benar').click();
    await page.clock.runFor(KILAS);
    await button(page, 'udahan').click();
    await expectTotals(page, 1, 0, 0);
    const row = page.getByRole('listitem').filter({ hasText: text, hasNotText: CREDITED });
    const [words, name, outcome] = await Promise.all(
      [text, NAME, 'ketebak'].map((part) => boxOf(row.getByText(part, { exact: true }))),
    );
    expect(name.height).toBeLessThan(30); // on one line
    expect(outcome.x).toBeGreaterThan(name.x + name.width);
    if (width < 640) {
      expect(name.x).toBeCloseTo(words.x, 0);
      expect(name.y).toBeGreaterThanOrEqual(words.y + words.height);
      expect(outcome.y).toBeLessThan(words.y + words.height);
    } else {
      expect(name.x).toBeGreaterThanOrEqual(words.x + words.width);
      expect(name.y).toBeLessThan(words.y + words.height);
    }
  });
}

test.describe('on a wide screen', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the setup has its decks beside the steps, and the frame of the hub', async ({ page }) => {
    await page.goto('/');
    const hub = await boxOf(title(page));
    await openSetup(page);
    expect((await boxOf(title(page))).x).toBeCloseTo(hub.x, 0);

    const steps = await boxOf(page.getByRole('main').locator('ol'));
    for (const name of ['deck bawaan', 'deck lu']) {
      const heading = await boxOf(page.getByRole('heading', { level: 2, name, exact: true }));
      expect(heading.x).toBeGreaterThanOrEqual(steps.x + steps.width);
    }
    const settings = await boxOf(page.locator('details'));
    expect(settings.x).toBeCloseTo(hub.x, 0);
    expect(settings.y).toBeGreaterThanOrEqual(steps.y + steps.height);
    expect(settings.y + settings.height).toBeLessThanOrEqual((await boxOf(bar(page))).y);
  });

  test('the bar of the setup stays on the screen while the decks scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await openSetup(page);
    for (const y of [0, 200, 5000]) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      const box = await boxOf(bar(page));
      expect(box.y + box.height).toBeCloseTo(600, 0);
    }
  });

  test('the other screens of the game start at the edge of the hub', async ({ page }) => {
    await page.goto('/');
    const { x } = await boxOf(title(page));
    const expectEdge = async (name: string) => {
      await expect(title(page)).toHaveText(name);
      expect((await boxOf(title(page))).x, name).toBeCloseTo(x, 0);
      const main = await boxOf(page.getByRole('main'));
      expect(main.width, name).toBeLessThanOrEqual(46 * 16);
    };
    await openSetup(page);
    await button(page, 'masukin deck').click();
    await expectEdge('masukin deck');
    await goOn(page, 'balik');

    await button(page, 'bikin deck').click();
    await expectEdge('pasang dulu, biar deck lu awet');
    await goOn(page, 'lanjut di sini aja');
    expect((await boxOf(page.getByRole('textbox', { name: 'nama deck', exact: true }))).x).toBeCloseTo(x, 0);
    await goOn(page, 'balik');

    await settle(page);
    await openPlayers(page);
    await expectEdge('siapa aja yang main');
    await addPlayers(page, ['Ani', 'Budi']);
    await goOn(page, 'lanjut');
    await expectEdge('oper HP ke Ani');
    await goOn(page, 'batal');
    await cardsChoice(page, 'gak nulis').check();
    await goOn(page, 'mulai');
    await expect(stage(page)).toBeVisible();
    await page.clock.runFor(SETTLE);
    await button(page, 'udahan').click();
    await expectEdge('rekap');
  });

  test('the main button of the recap is large and on the right', async ({ page }) => {
    await startSession(page);
    await button(page, 'udahan').click();
    await expectTotals(page, 0, 0, 0);
    const [again, back] = [await boxOf(button(page, 'main lagi')), await boxOf(button(page, 'balik'))];
    expect(again.x).toBeGreaterThan(back.x + back.width);
    expect(again.height).toBeGreaterThanOrEqual(48);
    await expect(button(page, 'main lagi')).toHaveCSS('font-size', '16px');
    const row = await boxOf(page.locator('.action-row'));
    expect(back.x).toBeCloseTo(row.x, 0);
    expect(again.x + again.width).toBeCloseTo(row.x + row.width, 0);
  });

  test('the button of a short screen follows its text', async ({ page }) => {
    const near = async (text: Locator) => {
      const [above, below] = [await boxOf(text), await boxOf(bar(page))];
      expect(below.y - (above.y + above.height)).toBeLessThan(120);
    };
    await openSetup(page);
    await button(page, 'bikin deck').click();
    await near(page.getByRole('main').locator('p').last());
    await goOn(page, 'lanjut di sini aja');
    await goOn(page, 'balik');

    await settle(page);
    await openPlayers(page);
    await cardsChoice(page, '3 kartu').check();
    await addPlayers(page, ['Ani', 'Budi']);
    await goOn(page, 'lanjut');
    await near(page.getByText('yang lain jangan ngintip.', { exact: true }));
    for (const name of ['Ani', 'Budi']) {
      await goOn(page, `gua ${name}, mulai nulis`);
      for (const n of [1, 2, 3]) {
        await page.getByRole('textbox').fill(`${name} ${n}`);
        await page.getByRole('textbox').press('Enter');
      }
    }
    await expect(title(page)).toHaveText('semua udah nulis');
    await near(title(page));
  });
});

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

  test('the screens that take a deck in stay readable', async ({ page }) => {
    await openSetup(page);
    await button(page, 'masukin deck').click();
    await expect(title(page)).toHaveText('masukin deck');
    await expectFits(page, page.getByRole('textbox'), button(page, 'buka'));

    await page.getByRole('textbox').fill(await fragmentOf({ name: 'jajan', style: 'jelasin', cards: [{ text: 'cilok' }] }));
    await button(page, 'buka').click();
    await expect(title(page)).toHaveText('deck kiriman');
    await expectFits(page, button(page, 'gak jadi'), button(page, 'simpen deck ini'));

    await button(page, 'simpen deck ini').click();
    await expectFits(page, page.getByText('kesimpen sebagai "jajan".'), button(page, 'balik ke deck'));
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
    await page.clock.runFor(SETTLE);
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
