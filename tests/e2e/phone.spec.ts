import { type Locator, type Page, expect } from '@playwright/test';
import sharp from 'sharp';
import { PRESETS } from '../../src/presets';
import {
  CREDITED,
  FRAMES,
  JEDA,
  KILAS,
  SETTLE,
  addPhotoCard,
  addPlayers,
  boxOf,
  button,
  card,
  cardsChoice,
  centreOf,
  denySensors,
  expectPhase,
  expectTotals,
  goOn,
  makeDeck,
  newCard,
  noise,
  openNewDeck,
  openPlayers,
  openSetup,
  passCountdown,
  settle,
  stage,
  startNamedSession,
  startSession,
  startSessionWithAnswers,
  tapReady,
  test,
} from './play-support';

const ROUNDING = 0.5; // px

type Box = Awaited<ReturnType<typeof boxOf>>;

async function expectInViewport(page: Page, ...targets: Locator[]) {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  for (const target of targets) {
    const box = await boxOf(target);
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

async function expectNoOverlap(targets: Locator[]) {
  const boxes = await Promise.all(targets.map(boxOf));
  boxes.forEach((a, i) => {
    boxes.slice(i + 1).forEach((b, j) => {
      const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      expect(Math.min(across, down), `${targets[i]} and ${targets[i + 1 + j]}`).toBeLessThanOrEqual(ROUNDING);
    });
  });
}

// Which edge of the screen the top of the card's stage lies along. The place of the buttons tells: `udahan` is in
// the top row, and `lewat` is to the left of `benar` in the bottom one.
async function expectTopOfCardAt(page: Page, edge: 'right' | 'left') {
  const [udahan, lewat, benar] = await Promise.all(
    ['udahan', 'lewat', 'benar'].map((name) => boxOf(button(page, name))),
  );
  if (edge === 'right') {
    expect(udahan.x).toBeGreaterThan(benar.x + benar.width);
    expect(lewat.y + lewat.height).toBeLessThan(benar.y);
  } else {
    expect(udahan.x + udahan.width).toBeLessThan(benar.x);
    expect(lewat.y).toBeGreaterThan(benar.y + benar.height);
  }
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

// Of the deck that is played here.
const PICTURED = new Set(
  PRESETS.find(({ name }) => name === 'Jajan Mulu')?.cards.flatMap(({ text, media }) => (media ? [text] : [])),
);

// A picture comes a moment after its card, and is hidden until it has loaded. The text then makes room for it and is
// fitted again a frame later.
async function expectCardFits(page: Page) {
  const pictures = PICTURED.has(await card(page).innerText()) ? 1 : 0;
  await expect(stage(page).locator('img:visible')).toHaveCount(pictures);
  await expect(stage(page).locator('img.hidden')).toHaveCount(0);
  await expect.poll(() => overflowOfParent(card(page))).toBe(0);
}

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

test('the setup tells how to play with a phone', async ({ page }) => {
  await openSetup(page);
  await expect(page.getByRole('main').locator('ol').getByRole('listitem')).toHaveText([
    'taro HP di jidat, layar ngadep ke temen.',
    'temen kasih clue atau peragain, lu nebak.',
    'nunduk buat benar, dongak buat lewat. bisa juga pake tombol.',
  ]);
});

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

test('a card and its answer fit the screen', async ({ page }) => {
  await startSessionWithAnswers(page);
  await stage(page).click();
  await passCountdown(page);
  await expectCardFits(page);
  await expectInViewport(page, card(page), ...answerButtons(page));
  await expectNoScroll(page);

  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expectCardFits(page);
  const parts = [
    card(page),
    button(page, 'udahan'),
    page.getByText('tap layar buat kartu berikutnya', { exact: true }),
  ];
  await expectInViewport(page, ...parts);
  await expectNoOverlap(parts);
  await expectNoScroll(page);

  await page.touchscreen.tap(...(await centreOf(card(page))));
  await expectPhase(page, 'siap');
});

test('udahan on the answer goes to the recap', async ({ page }) => {
  await startSessionWithAnswers(page);
  await stage(page).click();
  await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await button(page, 'udahan').tap();
  await expectTotals(page, 1, 0, 0);
});

test('the cover fits the screen', async ({ page }) => {
  await startOnCard(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jeda');
  const parts = [
    page.getByText('siap-siap', { exact: true }),
    page.getByText('tap buat lanjut', { exact: true }),
    button(page, 'udahan'),
  ];
  await expectInViewport(page, ...parts);
  await expectNoOverlap(parts);
  await expectNoScroll(page);
});

const SILENT_NOTE = 'sensor gak kebaca, pake tombol aja';
const TAP_LINE = 'atau tap layar buat mulai';
const PORTRAIT_SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 740 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
];
const LANDSCAPE_SIZES = [{ width: 844, height: 292 }];
// Left over for the safe areas of a real phone, which are zero in this browser.
const SPARE = 8; // px

const WIDE_NAME = 'W'.repeat(20); // the longest name there can be
const turnLine = (page: Page) => page.getByText(/^giliran /);

// The height of the stage's middle that its lines leave empty. Offsets do not turn with the stage.
const spareHeight = (page: Page) =>
  page.locator('[aria-live]').evaluate((box) => {
    const lines = [...box.children].filter((line) => line instanceof HTMLElement);
    const top = Math.min(...lines.map((line) => line.offsetTop));
    const bottom = Math.max(...lines.map((line) => line.offsetTop + line.offsetHeight));
    return box.clientHeight - (bottom - top);
  });

async function expectSiapHasRoom(page: Page, noteText: string | RegExp, turn?: Locator) {
  const note = page.getByText(noteText);
  const lines = [page.getByRole('heading', { name: 'taro di jidat' }), note, page.getByText(TAP_LINE)];
  if (turn) lines.unshift(turn);
  await expect(note).toBeVisible();
  // The note says how to answer, so no other line does.
  await expect(page.locator('[aria-live] > *')).toHaveCount(lines.length);

  const viewport = page.viewportSize();
  const upright = viewport !== null && viewport.width < viewport.height;
  const corners = [page.getByText(/^jelasin: /), button(page, 'udahan')];
  if (upright) corners.push(button(page, 'balik layar'));

  for (const size of upright ? PORTRAIT_SIZES : LANDSCAPE_SIZES) {
    await test.step(`${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await expectInViewport(page, ...lines, ...corners);
      await expectNoOverlap([...lines, ...corners]);
      for (const line of lines) expect(await overflowOfParent(line), `${line}`).toBe(0);
      const clipped = await note.evaluate((node) => ({
        x: node.scrollWidth - node.clientWidth,
        y: node.scrollHeight - node.clientHeight,
      }));
      expect(clipped).toEqual({ x: 0, y: 0 });
      expect(await spareHeight(page)).toBeGreaterThanOrEqual(SPARE);
      await expectNoScroll(page);
    });
  }
}

test('siap has room for the note about a silent sensor', async ({ page }) => {
  await startSession(page);
  await page.clock.runFor(1600);
  await expect(page.getByText(SILENT_NOTE)).toBeVisible();
  await expect(page.getByText(TAP_LINE)).toBeVisible();
  await expectSiapHasRoom(page, SILENT_NOTE);
});

test('siap has room for the note about denied sensors', async ({ page }) => {
  await denySensors(page);
  await startSession(page);
  await expectSiapHasRoom(page, /^izin sensor ditolak.*setelan situs di browser/);
});

test.describe('on an iPhone', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  });

  test('siap has room for the longer note about denied sensors', async ({ page }) => {
    await denySensors(page);
    await startSession(page);
    await expectSiapHasRoom(page, /^izin sensor ditolak.*tutup browsernya/);
  });

  test('siap has room for the turn and the longer note', async ({ page }) => {
    await denySensors(page);
    await startNamedSession(page, [WIDE_NAME, 'Budi']);
    await expectSiapHasRoom(page, /^izin sensor ditolak.*tutup browsernya/, turnLine(page));
  });
});

test('siap has room for a long name', async ({ page }) => {
  await startNamedSession(page, [WIDE_NAME, 'Budi']);
  await page.clock.runFor(1600);
  await expect(turnLine(page)).toHaveText(`giliran ${WIDE_NAME}`);
  await expectSiapHasRoom(page, SILENT_NOTE, turnLine(page));
});

test('siap tells a short name in large letters', async ({ page }) => {
  await startNamedSession(page, ['Ani', 'Budi']);
  await page.clock.runFor(1600);
  await expect(turnLine(page)).toHaveText('giliran Ani');
  await expectSiapHasRoom(page, SILENT_NOTE, turnLine(page));
  expect(await fontSize(turnLine(page))).toBeGreaterThanOrEqual(50);
});

test('an answer that names the next player fits the screen', async ({ page }) => {
  await startNamedSession(page, ['Ani', WIDE_NAME]);
  await stage(page).click();
  await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  const parts = [
    card(page),
    button(page, 'udahan'),
    page.getByText(`tap layar, terus oper ke ${WIDE_NAME}`, { exact: true }),
  ];
  const viewport = page.viewportSize();
  const upright = viewport !== null && viewport.width < viewport.height;
  for (const size of upright ? PORTRAIT_SIZES : LANDSCAPE_SIZES) {
    await test.step(`${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await expect.poll(() => overflowOfParent(card(page))).toBe(0);
      await expectInViewport(page, ...parts);
      await expectNoOverlap(parts);
      await expectNoScroll(page);
    });
  }
});

test('a picture and the longest text fit next to each other', async ({ page }) => {
  const text = 'orang yang selalu bilang otw padahal masih rebahan di kasur';
  const longest = text.padEnd(60, 'r');
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill(longest);
  const buffer = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#0a7' } }).jpeg().toBuffer();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer });
  await expect(page.locator('img')).toBeVisible();
  await button(page, 'tambah').click();
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
  await button(page, 'selesai').click();
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
  expect(await passCountdown(page)).toBe(longest);

  const picture = stage(page).locator('img');
  await expect(picture).toBeVisible();
  const parts = [picture, card(page), ...answerButtons(page)];
  const viewport = page.viewportSize();
  const upright = viewport !== null && viewport.width < viewport.height;
  for (const size of upright ? PORTRAIT_SIZES : LANDSCAPE_SIZES) {
    await test.step(`${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await expect.poll(() => overflowOfParent(card(page))).toBe(0);
      await expectInViewport(page, ...parts);
      await expectNoOverlap(parts);
      await expectNoScroll(page);
    });
  }
});

// Every target a finger goes for; a radio button is tapped by its label.
const TARGETS = 'main :is(button, a, select, label:has(input), input:not([type=radio], [type=checkbox], [hidden]))';
const MIN_TARGET = 44; // px

const bottomBar = (page: Page) => page.locator('main > .action-bar');

// What the bar at the bottom lies over, by its text or tag, with the page scrolled to its end.
const coveredByBar = (page: Page) =>
  bottomBar(page).evaluate((bar, rounding) => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const top = bar.getBoundingClientRect().top + rounding;
    return [...document.querySelectorAll('main *')]
      .filter((node) => !bar.contains(node) && node.getBoundingClientRect().bottom > top)
      .map((node) => node.textContent?.trim() || node.tagName);
  }, ROUNDING);

async function expectScreenFits(page: Page, { bar = true } = {}) {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  for (const size of viewport.width < viewport.height ? PORTRAIT_SIZES : LANDSCAPE_SIZES) {
    await test.step(`${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBe(0);

      const targets = await page.locator(TARGETS).all();
      expect(targets.length).toBeGreaterThan(0);
      for (const target of targets) {
        const box = await boxOf(target);
        const label = `${await target.evaluate((node) => node.outerHTML)} at ${JSON.stringify(box)}`;
        expect(box.width, label).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(box.height, label).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(box.x, label).toBeGreaterThanOrEqual(-ROUNDING);
        expect(box.x + box.width, label).toBeLessThanOrEqual(size.width + ROUNDING);
      }

      await expect(bottomBar(page)).toHaveCount(bar ? 1 : 0);
      if (!bar) return;
      expect(await coveredByBar(page)).toEqual([]);
      await expectInViewport(page, bottomBar(page));
    });
  }
}

// Different texts of one length, about as wide as that many letters can be.
const wideTexts = (count: number, length: number) =>
  Array.from({ length: count }, (_, i) => String.fromCharCode(97 + i).padStart(length, 'Wm'));

const secretField = (page: Page) => page.getByRole('textbox', { name: 'kartu buat ditebak yang lain', exact: true });

// From a fresh setup to the first hand-over screen, with three cards to write for each of two players.
async function openWriting(page: Page, names: readonly string[]) {
  await openSetup(page);
  await openPlayers(page);
  await addPlayers(page, names);
  await cardsChoice(page, '3 kartu').check();
  await goOn(page, 'lanjut');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`oper HP ke ${names[0]}`);
}

test('the editor with its cards open fits the screen', async ({ page }) => {
  const cards = wideTexts(12, 60);
  await openSetup(page);
  await makeDeck(page, cards);
  await button(page, 'intip').click();
  await expect(page.getByRole('listitem')).toHaveCount(cards.length);
  await expectScreenFits(page);

  await button(page, `ubah kartu ${cards[0]}`).click();
  await expect(page.getByRole('textbox', { name: 'isi kartu', exact: true })).toBeVisible();
  await expectScreenFits(page);
});

test('the share panel fits the screen with everything it can say', async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.set(navigator, 'share', () => Promise.resolve());
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
  });
  await openSetup(page);
  await makeDeck(page, noise(40, 50));
  await addPhotoCard(page, 'kucing');
  await expectScreenFits(page);
  await button(page, 'bagiin').click();
  await expect(page.getByText(/^1 kartu fotonya gak ikut di link\./)).toBeVisible();
  await expect(page.getByText(/^linknya panjang \(\d{4} karakter\)\./)).toBeVisible();
  await button(page, 'salin link').click();
  await expect(page.getByRole('textbox', { name: 'link deck', exact: true })).toBeVisible();
  await expect(button(page, 'kirim link')).toBeVisible();
  await expectScreenFits(page);
});

test('the players screen fits twelve long names', async ({ page }) => {
  const names = wideTexts(12, 20);
  await openSetup(page);
  await openPlayers(page);
  await addPlayers(page, names);
  await expect(page.getByRole('listitem')).toHaveCount(names.length);
  await expectScreenFits(page);
});

test('handing over, writing and the named recap fit the screen', async ({ page }) => {
  const names = wideTexts(2, 20);
  const cards = wideTexts(3, 60);
  await openWriting(page, names);
  await expectScreenFits(page);

  await goOn(page, `gua ${names[0]}, mulai nulis`);
  await expect(secretField(page)).toBeVisible();
  await expectScreenFits(page, { bar: false });

  for (const [turn, name] of names.entries()) {
    if (turn > 0) await goOn(page, `gua ${name}, mulai nulis`);
    for (const [index, text] of cards.entries()) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name}, kartu ${index + 1} dari 3`);
      await secretField(page).fill(text);
      await secretField(page).press('Enter');
    }
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('semua udah nulis');
  await expectScreenFits(page);

  // One passed and one that runs out of time, so that the score has all its parts.
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
  await passCountdown(page);
  await button(page, 'lewat').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jeda');
  await page.clock.runFor(JEDA);
  await expectPhase(page, 'kartu');
  await page.clock.runFor(60_000 + KILAS);
  await expectPhase(page, 'jawaban');
  await button(page, 'udahan').click();
  await expectTotals(page, 0, 1, 1);
  for (const name of ['yang belom ketebak aja', 'isi kartu baru']) await expect(button(page, name)).toBeVisible();
  const scores = page.getByRole('list', { name: 'skor', exact: true }).getByRole('listitem');
  await expect(scores).toHaveCount(names.length);
  for (const name of names) await expect(scores.filter({ hasText: name })).toHaveCount(1);
  await expectScreenFits(page);

  const viewport = page.viewportSize();
  if (viewport === null || viewport.width > viewport.height) return;
  // Next to the longest name on the narrowest phone, a long card still has more than half of the row.
  await page.setViewportSize(PORTRAIT_SIZES[0]);
  const row = page.getByRole('list').filter({ hasNotText: CREDITED }).last().getByRole('listitem').first();
  const text = row.locator('> span').first();
  await text.evaluate((node, long) => {
    node.textContent = long;
  }, cards[0]);
  expect((await boxOf(text)).width).toBeGreaterThan((await boxOf(row)).width / 2);
});

test.describe('landscape', () => {
  test.skip(({ viewport }) => viewport === null || viewport.width < viewport.height, 'needs a landscape screen');

  test('siap fits the screen', async ({ page }) => {
    await startSession(page);
    await page.clock.runFor(1600); // until the note about the missing sensor joins the other lines
    const lines = page.locator('[aria-live] > *');
    await expect(lines).toHaveCount(3);
    for (const line of await lines.all()) {
      await expectInViewport(page, line);
      expect(await overflowOfParent(line), await line.innerText()).toBe(0);
    }
    await expectInViewport(page, page.getByText(/^jelasin: /), button(page, 'udahan'));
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
    const box = await boxOf(card(page));
    expect(box.height).toBeGreaterThan(box.width);
    await expectTopOfCardAt(page, 'right');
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
    await expectTopOfCardAt(page, 'left');
    await expectInViewport(page, card(page), ...answerButtons(page));
  });

  /** The middle of what two controls have in common, each measured on its own screen. */
  function overlapOf(a: Box, b: Box): [x: number, y: number] {
    const [left, right] = [Math.max(a.x, b.x), Math.min(a.x + a.width, b.x + b.width)];
    const [top, bottom] = [Math.max(a.y, b.y), Math.min(a.y + a.height, b.y + b.height)];
    expect(right).toBeGreaterThan(left);
    expect(bottom).toBeGreaterThan(top);
    return [(left + right) / 2, (top + bottom) / 2];
  }

  // Starts a round with a double tap, and once more just before the ready screen listens.
  async function doubleTap(page: Page, place: [x: number, y: number], rotation: string) {
    await settle(page);
    await page.touchscreen.tap(...place);
    await expectPhase(page, 'siap');
    await page.touchscreen.tap(...place);
    await page.clock.runFor(FRAMES);
    await expectPhase(page, 'siap');
    await expect(stage(page)).toHaveAttribute('data-rotation', rotation);
    await page.clock.runFor(SETTLE - FRAMES - 1);
    await page.touchscreen.tap(...place);
    await page.clock.runFor(1);
    await expectPhase(page, 'siap');
    await expect(stage(page)).toHaveAttribute('data-rotation', rotation);
  }

  test('a double tap on mulai or main lagi does not end the round', async ({ page }) => {
    await startSession(page);
    const end = await boxOf(button(page, 'udahan'));
    await button(page, 'udahan').click();
    for (const name of ['main lagi', 'mulai']) {
      const place = overlapOf(await boxOf(button(page, name)), end);
      await doubleTap(page, place, 'right-up');
      // From here on the same place ends it.
      await page.touchscreen.tap(...place);
      await expectTotals(page, 0, 0, 0);
      if (name === 'main lagi') await goOn(page, 'balik');
    }
  });

  test('a double tap on mulai or main lagi does not turn the stage over', async ({ page }) => {
    await startSession(page);
    await button(page, 'balik layar').click();
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    const turn = await boxOf(button(page, 'balik layar'));
    await button(page, 'udahan').click();
    for (const name of ['main lagi', 'mulai']) {
      const place = overlapOf(await boxOf(button(page, name)), turn);
      await doubleTap(page, place, 'left-up');
      // From here on the same place turns it.
      await page.touchscreen.tap(...place);
      await expect(stage(page)).toHaveAttribute('data-rotation', 'right-up');
      await button(page, 'balik layar').click();
      await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
      await button(page, 'udahan').click();
      if (name === 'main lagi') await goOn(page, 'balik');
    }
  });

  test('main lagi keeps the stage the way it was turned', async ({ page }) => {
    await startSession(page);
    await button(page, 'balik layar').click();
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    await button(page, 'udahan').click();
    await goOn(page, 'main lagi');
    await expectPhase(page, 'siap');
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
  });
});
