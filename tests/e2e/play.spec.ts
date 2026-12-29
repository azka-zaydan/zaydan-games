import { type Page, expect, test as base } from '@playwright/test';

// Every test fails on an uncaught error or anything logged as one.
const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

// Frames come every 16 ms, so each wait is a little longer than what it waits for.
const FRAMES = 50;
const HITUNG = 3000 + FRAMES;
const KILAS = 800 + FRAMES;
const JEDA = 3000 + FRAMES;

const stage = (page: Page) => page.locator('[data-phase]');
const card = (page: Page) => page.locator('[data-card]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const total = (page: Page, outcome: string) => page.locator(`[data-total="${outcome}"]`);

async function openSetup(page: Page) {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00') });
  await page.goto('/jidatan/');
  await expect(button(page, 'mulai')).toBeVisible();
  // From here on time only moves in `runFor`, so nothing depends on how fast the test runs.
  await page.clock.pauseAt(new Date('2026-01-01T11:00:00'));
}

async function startSession(page: Page) {
  await openSetup(page);
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
}

async function expectPhase(page: Page, phase: string) {
  await expect(stage(page)).toHaveAttribute('data-phase', phase);
}

async function passCountdown(page: Page): Promise<string> {
  await expectPhase(page, 'hitung');
  await page.clock.runFor(HITUNG);
  return readCard(page);
}

async function readCard(page: Page): Promise<string> {
  await expectPhase(page, 'kartu');
  await expect(card(page)).not.toBeEmpty();
  return card(page).innerText();
}

async function expectTotals(page: Page, benar: number, lewat: number, waktuAbis: number) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('rekap');
  await expect(total(page, 'benar')).toContainText(String(benar));
  await expect(total(page, 'lewat')).toContainText(String(lewat));
  await expect(total(page, 'waktu-abis')).toContainText(String(waktuAbis));
}

test('a session with the buttons', async ({ page }) => {
  await openSetup(page);
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await expect(page.getByText(/^1 deck/)).toBeVisible();
  await button(page, 'mulai').click();

  await expect(page.getByText('taro di jidat')).toBeVisible();
  await stage(page).click();
  await expect(page.getByText('3', { exact: true })).toBeVisible();
  const a = await passCountdown(page);

  await button(page, 'benar').click();
  await expect(page.getByText('BENAR', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(card(page)).toHaveText(a);
  await expect(page.getByText('ketebak', { exact: true })).toBeVisible();

  await button(page, 'kartu berikutnya').click();
  await stage(page).click();
  const b = await passCountdown(page);
  expect(b).not.toBe(a);

  await button(page, 'lewat').click();
  await expect(page.getByText('LEWAT', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expect(page.getByText('siap-siap')).toBeVisible();
  await page.clock.runFor(JEDA);
  expect(await readCard(page)).not.toBe(b);

  await button(page, 'udahan').click();
  await expectTotals(page, 1, 1, 0);
  const rows = page.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(a);
  await expect(rows.nth(0)).toContainText('ketebak');
  await expect(rows.nth(1)).toContainText(b);
  await expect(rows.nth(1)).toContainText('lewat');
  await expect(page.getByText(/kartu belom keluar$/)).toBeVisible();

  await button(page, 'yang belom ketebak aja').click();
  await expect(page.getByText('taro di jidat')).toBeVisible();
  await button(page, 'udahan').click();
  await button(page, 'balik').click();
  await expect(page.getByRole('checkbox', { name: /Jajan Mulu/ })).toBeChecked();
});

test('a session with the keyboard', async ({ page }) => {
  await startSession(page);
  await page.keyboard.press('Space');
  await passCountdown(page);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText('BENAR', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await page.keyboard.press('Enter');
  await expectPhase(page, 'siap');
  await page.keyboard.press('Space');
  await passCountdown(page);
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('LEWAT', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expectTotals(page, 1, 1, 0);
});

test.describe('on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a mouse click does not change what Space means', async ({ page }) => {
    await startSession(page);
    // This button stays on the stage after the click, so it could keep the focus.
    await button(page, 'balik layar').click();
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    await page.keyboard.press('Space');
    await expectPhase(page, 'hitung');
  });

  test('a flip made before the sensor knows the side gives way to it', async ({ page }) => {
    const turnTo = async (beta: number, gamma: number) => {
      await page.evaluate(
        (angles) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', angles)),
        { beta, gamma },
      );
      await page.clock.runFor(FRAMES);
    };

    await startSession(page);
    await turnTo(90, 0); // upright: no side yet
    await button(page, 'balik layar').click();
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    await turnTo(0, 80); // on its side, left edge up
    await expect(stage(page)).toHaveAttribute('data-rotation', 'left-up');
    await button(page, 'balik layar').click();
    await expect(stage(page)).toHaveAttribute('data-rotation', 'right-up');
    await turnTo(0, 80);
    await expect(stage(page)).toHaveAttribute('data-rotation', 'right-up');
  });
});

test('permission denied', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['DeviceOrientationEvent', 'DeviceMotionEvent']) {
      const type = Reflect.get(window, name) ?? class extends Event {};
      Reflect.set(type, 'requestPermission', () => Promise.resolve('denied'));
      Reflect.set(window, name, type);
    }
  });
  await startSession(page);
  await expect(page.getByText(/^izin sensor ditolak/)).toBeVisible();
  await stage(page).click();
  await passCountdown(page);
  await button(page, 'benar').click();
  await expect(page.getByText('BENAR', { exact: true })).toBeVisible();
});

test('the page is hidden in the middle of a card', async ({ page }) => {
  const setVisibility = (state: DocumentVisibilityState) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);

  await startSession(page);
  await stage(page).click();
  const a = await passCountdown(page);
  await setVisibility('hidden');
  await expect(page.getByText('taro di jidat')).toBeVisible();
  await expect(page.getByText(a, { exact: true })).toHaveCount(0);
  await setVisibility('visible');
  await stage(page).click();
  expect(await passCountdown(page)).toBe(a);
});

test('time runs out', async ({ page }) => {
  await startSession(page);
  await stage(page).click();
  const a = await passCountdown(page);
  await expect(page.locator('[data-timer]')).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(page.getByText('WAKTU ABIS', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(card(page)).toHaveText(a);
  await expect(page.getByText('waktu abis', { exact: true })).toBeVisible();
});

test('a held key counts once', async ({ page }) => {
  await startSession(page);
  await page.keyboard.down('Space');
  await passCountdown(page);
  // Still held: on a card a new press of Space would answer it.
  await page.keyboard.down('Space');
  await expectPhase(page, 'kartu');
});

test('mulai stays off without a deck', async ({ page }) => {
  await openSetup(page);
  await expect(button(page, 'mulai')).toBeDisabled();
  await expect(page.getByText('pilih deck dulu')).toBeVisible();
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await expect(button(page, 'mulai')).toBeEnabled();
});

test('no sensor here', async ({ page }) => {
  await startSession(page);
  await expect(page.getByText('sensor gak kebaca, pake tombol aja')).toHaveCount(0);
  await page.clock.runFor(1600);
  await expect(page.getByText('sensor gak kebaca, pake tombol aja')).toBeVisible();
  await expect(page.getByText('↓ atau spasi: benar · ↑: lewat · esc: udahan')).toBeVisible();
});
