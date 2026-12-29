import { type Locator, type Page, expect } from '@playwright/test';
import { KILAS, button, card, expectPhase, passCountdown, stage, startSession, test } from './play-support';

const ROUNDING = 0.5; // px

async function expectInViewport(page: Page, ...targets: Locator[]) {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  for (const target of targets) {
    const box = await target.boundingBox();
    if (box === null) throw new Error(`not on screen: ${target}`);
    const label = `${target} at ${JSON.stringify(box)}`;
    expect(box.x, label).toBeGreaterThanOrEqual(-ROUNDING);
    expect(box.y, label).toBeGreaterThanOrEqual(-ROUNDING);
    expect(box.x + box.width, label).toBeLessThanOrEqual(viewport.width + ROUNDING);
    expect(box.y + box.height, label).toBeLessThanOrEqual(viewport.height + ROUNDING);
  }
}

async function expectNoScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
    return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
  });
  expect(overflow).toEqual({ x: 0, y: 0 });
}

// How far an element, or anything in it, sticks out of its parent in either direction; 0 when it does not.
const overflowOfParent = (target: Locator) =>
  target.evaluate((node) => {
    const parent = node.parentElement;
    if (parent === null) return Infinity;
    const inner = node.getBoundingClientRect();
    const outer = parent.getBoundingClientRect();
    return Math.max(
      0,
      node.scrollWidth - parent.clientWidth,
      node.scrollHeight - parent.clientHeight,
      // Half a pixel of rounding is not an overflow.
      Math.floor(outer.left - inner.left + 0.5),
      Math.floor(outer.top - inner.top + 0.5),
      Math.floor(inner.right - outer.right + 0.5),
      Math.floor(inner.bottom - outer.bottom + 0.5),
    );
  });

const fontSize = (target: Locator) => target.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));

// Puts another text in the card and resizes the screen a little, which makes the game fit it again.
async function refit(page: Page, text: string): Promise<number> {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  // Not a size the fit can choose, so any other size is a new one.
  const unfitted = '1px';
  await card(page).evaluate(
    (node, next) => {
      node.textContent = next.text;
      node.style.fontSize = next.unfitted;
    },
    { text, unfitted },
  );
  await page.setViewportSize({ width: viewport.width + 2, height: viewport.height });
  await expect.poll(() => card(page).evaluate((node) => node.style.fontSize)).not.toBe(unfitted);
  return fontSize(card(page));
}

async function startOnCard(page: Page) {
  await startSession(page);
  await stage(page).click();
  await passCountdown(page);
}

const answerButtons = (page: Page) => [button(page, 'benar'), button(page, 'lewat'), button(page, 'udahan')];

test('the card text always fits its box', async ({ page }) => {
  await startOnCard(page);
  const long = await refit(page, 'W'.repeat(60));
  expect(await overflowOfParent(card(page))).toBe(0);
  await expectInViewport(page, card(page));
  const short = await refit(page, 'Oke');
  expect(await overflowOfParent(card(page))).toBe(0);
  await expectInViewport(page, card(page));
  expect(short).toBeGreaterThan(long);
});

test.describe('landscape', () => {
  test.skip(({ viewport }) => viewport === null || viewport.width < viewport.height, 'needs a landscape screen');

  test('siap fits the screen', async ({ page }) => {
    await startSession(page);
    await page.clock.runFor(1600); // until the note about the missing sensor joins the other lines
    const lines = page.locator('[aria-live] > *');
    await expect(lines).toHaveCount(4);
    for (const line of await lines.all()) {
      await expectInViewport(page, line);
      expect(await overflowOfParent(line), await line.innerText()).toBe(0);
    }
    await expectInViewport(page, page.getByText(/^jelasin: /), button(page, 'udahan'));
    await expectNoScroll(page);
  });

  test('a card and its answer fit the screen', async ({ page }) => {
    await startOnCard(page);
    await expectInViewport(page, card(page), ...answerButtons(page));
    expect(await overflowOfParent(card(page))).toBe(0);
    await expectNoScroll(page);

    await button(page, 'benar').click();
    await page.clock.runFor(KILAS);
    await expectPhase(page, 'jawaban');
    await expectInViewport(page, card(page), button(page, 'udahan'), button(page, 'kartu berikutnya'));
    expect(await overflowOfParent(card(page))).toBe(0);
    await expectNoScroll(page);
  });

  test('a short card is large', async ({ page }) => {
    await startOnCard(page);
    expect(await refit(page, 'Es teh')).toBeGreaterThanOrEqual(40);
  });
});

test.describe('portrait', () => {
  test.skip(({ viewport }) => viewport === null || viewport.width > viewport.height, 'needs a portrait screen');

  test('a card is drawn sideways', async ({ page }) => {
    await startOnCard(page);
    await expect(stage(page)).toHaveAttribute('data-rotation', 'right-up');
    const box = await card(page).boundingBox();
    expect(box?.height).toBeGreaterThan(box?.width ?? Infinity);
    await expectInViewport(page, card(page), ...answerButtons(page));
    await button(page, 'benar').click();
    await expect(page.getByText('BENAR', { exact: true })).toBeVisible();
  });

  test('balik layar turns it the other way up', async ({ page }) => {
    await startSession(page);
    await expect(stage(page)).toHaveAttribute('data-rotation', 'right-up');
    const buttons = [button(page, 'balik layar'), button(page, 'udahan')];
    await expectInViewport(page, ...buttons);
    await buttons[0].click();
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    await expectInViewport(page, ...buttons);
    await stage(page).click();
    await passCountdown(page);
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    await expectInViewport(page, card(page), ...answerButtons(page));
  });
});
