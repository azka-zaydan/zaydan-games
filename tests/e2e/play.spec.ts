import { type Page, expect } from '@playwright/test';
import {
  CREDITED,
  FRAMES,
  KILAS,
  SETTLE,
  boxOf,
  button,
  card,
  cardTime,
  centreOf,
  denySensors,
  expectPhase,
  expectTotals,
  goOn,
  makeDeck,
  openSettings,
  openSetup,
  passCountdown,
  passCover,
  pickAndStart,
  readCard,
  settle,
  stage,
  startSession,
  startSessionWithAnswers,
  tapReady,
  test,
  timerShare,
  turnTime,
} from './play-support';

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });

test('a session with the buttons', async ({ page }) => {
  await openSetup(page);
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await expect(page.getByText(/^1 deck/)).toBeVisible();
  await button(page, 'mulai').click();

  await expect(page.getByText('belakangin layarnya')).toBeVisible();
  await tapReady(page);
  await expect(page.getByText('3', { exact: true })).toBeVisible();
  const a = await passCountdown(page);

  await button(page, 'benar').click();
  await expect(page.getByText('BENAR', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expect(page.getByText('siap-siap')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(button(page, 'kartu berikutnya')).toHaveCount(0);
  const b = await passCover(page);
  expect(b).not.toBe(a);
  await expect(button(page, 'kartu berikutnya')).toHaveCount(0);

  await button(page, 'lewat').click();
  await expect(page.getByText('LEWAT', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expect(page.getByText('siap-siap')).toBeVisible();
  expect(await passCover(page)).not.toBe(b);

  await button(page, 'udahan').click();
  await expectTotals(page, 1, 1, 0);
  await expect(heading(page, 'rekap')).toBeFocused();
  const rows = page.getByRole('listitem').filter({ hasNotText: CREDITED });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(a);
  await expect(rows.nth(0)).toContainText('ketebak');
  await expect(rows.nth(1)).toContainText(b);
  await expect(rows.nth(1)).toContainText('lewat');
  await expect(page.getByText(/kartu belom keluar$/)).toBeVisible();

  await goOn(page, 'yang belom ketebak aja');
  await expect(page.getByText('belakangin layarnya')).toBeVisible();
  await goOn(page, 'udahan');
  await goOn(page, 'balik');
  await expect(page.getByRole('checkbox', { name: /Jajan Mulu/ })).toBeChecked();
  await expect(heading(page, 'Jidatan')).toBeFocused();
});

// The second tap of a double tap comes at once, and one just before the screen listens is dropped as well.
async function tapTooSoon(page: Page, place: [x: number, y: number]) {
  await page.mouse.click(...place);
  await page.clock.runFor(SETTLE - 1);
  await page.mouse.click(...place);
}

test('a double tap on mulai or main lagi does not skip the ready screen', async ({ page }) => {
  await openSetup(page);
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  for (const name of ['mulai', 'main lagi']) {
    const place = await centreOf(button(page, name));
    await page.clock.runFor(SETTLE);
    await page.mouse.click(...place);
    await expectPhase(page, 'siap');
    await tapTooSoon(page, place);
    await expectPhase(page, 'siap');

    await page.clock.runFor(1);
    await page.mouse.click(...place);
    await expectPhase(page, 'hitung');
    await button(page, 'udahan').click();
    await expect(heading(page, 'rekap')).toBeVisible();
  }
});

test('udahan on the only card says that no card was answered', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await goOn(page, 'mulai');
  await tapReady(page);
  await passCountdown(page);
  await button(page, 'udahan').click();
  await expectTotals(page, 0, 0, 0);
  await expect(page.getByText('belom ada kartu yang kejawab.', { exact: true })).toBeVisible();
  // The card did come up, so none is left to count.
  await expect(page.getByText(/kartu belom keluar$/)).toHaveCount(0);
});

test('a double tap on the last answer does not leave the recap', async ({ page }) => {
  await openSetup(page);
  await openSettings(page);
  await page.getByRole('checkbox', { name: 'liat jawaban dulu', exact: true }).check();
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await goOn(page, 'mulai');
  await tapReady(page);
  await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await stage(page).click();
  await expectTotals(page, 1, 0, 0);

  const again = await centreOf(button(page, 'main lagi'));
  await page.mouse.click(...(await centreOf(button(page, 'balik'))));
  await tapTooSoon(page, again);
  await expectTotals(page, 1, 0, 0);

  await page.clock.runFor(1);
  await page.mouse.click(...again);
  await expectPhase(page, 'siap');
});

test('a double tap that ends a cover does not answer the card behind it', async ({ page }) => {
  await startSession(page);
  await stage(page).click();
  await passCountdown(page);
  const place = await centreOf(button(page, 'benar'));
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jeda');
  await page.mouse.click(...place);
  const shown = await readCard(page);
  await tapTooSoon(page, place);
  await page.keyboard.press('ArrowUp');
  expect(await readCard(page)).toBe(shown);

  await page.clock.runFor(1);
  await page.mouse.click(...place);
  await expectPhase(page, 'kilas');
});

test('Escape leaves the ready screen only once that has settled', async ({ page }) => {
  await openSetup(page);
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
  await page.keyboard.press('Escape');
  await page.clock.runFor(SETTLE - 1);
  await page.keyboard.press('Escape');
  await expectPhase(page, 'siap');

  await page.clock.runFor(1);
  await page.keyboard.press('Escape');
  await expect(heading(page, 'rekap')).toBeVisible();
});

test('a session with the keyboard', async ({ page }) => {
  await openSetup(page);
  await expect(page.locator('body')).toBeFocused();
  await pickAndStart(page);
  // The button that was clicked is gone, and the keys work without a focused element.
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Space');
  const first = await passCountdown(page);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText('BENAR', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jeda');
  await expect(button(page, 'kartu berikutnya')).toHaveCount(0);
  expect(await passCover(page)).not.toBe(first);
  await expect(button(page, 'kartu berikutnya')).toHaveCount(0);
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
  await denySensors(page);
  await startSession(page);
  // A laptop is told about its keys, not about a sensor that nobody misses there.
  await expect(page.getByText('↓ atau spasi: benar · ↑: lewat · esc: udahan', { exact: true })).toBeVisible();
  await expect(page.getByText(/sensor/)).toHaveCount(0);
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
  await expect(page.getByText('belakangin layarnya')).toBeVisible();
  await expect(page.getByText(a, { exact: true })).toHaveCount(0);
  await setVisibility('visible');
  await tapReady(page);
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
  await expect(page.getByText('siap-siap')).toBeVisible();
  expect(await passCover(page)).not.toBe(a);
});

test('a turn whose time ran out goes to someone else', async ({ page }) => {
  await openSetup(page);
  await openSettings(page);
  await cardTime(page, '30 detik').check();
  await turnTime(page, '60 detik').check();
  await pickAndStart(page);
  const handover = page.getByText('ganti orang', { exact: true });
  await expect(handover).toHaveCount(0);
  await stage(page).click();
  await passCountdown(page);
  await page.clock.runFor(30_000 + KILAS);
  await passCover(page);
  await page.clock.runFor(30_000 + KILAS);
  await expectPhase(page, 'siap');
  await expect(handover).toBeVisible();
  await expect(heading(page, 'belakangin layarnya')).toBeVisible();

  await tapReady(page);
  await passCountdown(page);
  expect(await timerShare(page)).toBeGreaterThan(0.99);
});

test('without a time per turn nobody is told to hand over', async ({ page }) => {
  await startSessionWithAnswers(page);
  for (let round = 0; round < 3; round++) {
    await expectPhase(page, 'siap');
    await expect(page.getByText('belakangin layarnya')).toBeVisible();
    await expect(page.getByText('ganti orang', { exact: true })).toHaveCount(0);
    await tapReady(page);
    await passCountdown(page);
    await page.clock.runFor(60_000 + KILAS);
    await expectPhase(page, 'jawaban');
    await stage(page).click();
  }
  await expectPhase(page, 'siap');
  await expect(page.getByText('ganti orang', { exact: true })).toHaveCount(0);
});

test('liat jawaban dulu stops on the answer and a tap anywhere goes on', async ({ page }) => {
  await startSessionWithAnswers(page);

  const answerNextCard = async () => {
    await tapReady(page);
    const shown = await passCountdown(page);
    await button(page, 'benar').click();
    await page.clock.runFor(KILAS);
    await expectPhase(page, 'jawaban');
    await expect(card(page)).toHaveText(shown);
    await expect(page.getByText('ketebak', { exact: true })).toBeVisible();
    await expect(page.getByText('klik layar atau pencet enter buat kartu berikutnya', { exact: true })).toBeVisible();
  };

  await answerNextCard();
  await page.mouse.click(...(await centreOf(card(page))));
  await expectPhase(page, 'siap');
  await answerNextCard();
  await page.keyboard.press('Space');
  await expectPhase(page, 'siap');
});

test('liat jawaban dulu stops on the answer after the time ran out', async ({ page }) => {
  await startSessionWithAnswers(page);
  await stage(page).click();
  const shown = await passCountdown(page);
  await page.clock.runFor(60_000);
  await expect(page.getByText('WAKTU ABIS', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(card(page)).toHaveText(shown);
  await expect(page.getByText('waktu abis', { exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expectPhase(page, 'siap');
});

test('the cover says click on a laptop', async ({ page }) => {
  await startSession(page);
  await stage(page).click();
  const first = await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jeda');
  await expect(page.getByText('klik layar atau pencet enter buat lanjut', { exact: true })).toBeVisible();
  // The clock stands still, so only the key can end the cover.
  await page.keyboard.press('Space');
  expect(await readCard(page)).not.toBe(first);
});

test('a held key counts once', async ({ page }) => {
  await startSession(page);
  await page.keyboard.down('Space');
  await passCountdown(page);
  // Still held: on a card a new press of Space would answer it.
  await page.keyboard.down('Space');
  await expectPhase(page, 'kartu');
});

test('a held key presses the focused tap layer once', async ({ page }) => {
  await startSessionWithAnswers(page);
  await stage(page).click();
  await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  // Backwards, since the browser goes on from where the button was that is gone now.
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, 'udahan')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: /^klik layar/ })).toBeFocused();

  await page.keyboard.down('Enter');
  await expectPhase(page, 'siap');
  await settle(page);
  // The next screen has a tap layer as well, and the key is still down.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await page.clock.runFor(FRAMES);
  await expectPhase(page, 'siap');

  // Space presses when it is let go, also after it was held.
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await expectPhase(page, 'siap');
  await page.keyboard.up('Space');
  await expectPhase(page, 'hitung');
});

test('the bar of the browser has the colour of the stage while that is up', async ({ page }) => {
  const [PAPER, INK, LIME] = ['rgb(244, 244, 240)', 'rgb(21, 22, 26)', 'rgb(232, 255, 89)'];
  const expectBar = (colour: string) =>
    expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', colour);
  await openSetup(page);
  await expectBar('#f4f4f0');
  for (const leave of ['udahan', 'Escape']) {
    if (leave === 'udahan') await pickAndStart(page);
    else await goOn(page, 'main lagi');
    await tapReady(page);
    await passCountdown(page);
    await expectBar(PAPER);
    await button(page, 'benar').click();
    await expectBar(LIME);
    await page.clock.runFor(KILAS);
    await expectPhase(page, 'jeda');
    await expectBar(INK);
    if (leave === 'udahan') await button(page, 'udahan').click();
    else await page.keyboard.press('Escape');
    await expectTotals(page, 1, 0, 0);
    await expectBar('#f4f4f0');
  }
});

test('the play screen is the main part of the page', async ({ page }) => {
  await startSession(page);
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('main')).toHaveAttribute('data-phase', 'siap');
});

test('udahan keeps its corner on the answer', async ({ page }) => {
  await startSessionWithAnswers(page);
  await tapReady(page);
  await passCountdown(page);
  const corner = await boxOf(button(page, 'udahan'));
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(button(page, 'udahan')).toHaveCount(1);
  expect(await boxOf(button(page, 'udahan'))).toEqual(corner);
});

for (const [width, height, padding] of [[844, 390, '12px 16px'], [1440, 900, '18px 27px']] as const) {
  test(`the edge of the stage grows with the screen, ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await startSession(page);
    await expect(stage(page)).toHaveCSS('padding', padding);
  });
}

test('the card keeps half of the stage at double text size', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await startSession(page);
  await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  await tapReady(page);
  await passCountdown(page);
  expect((await boxOf(card(page).locator('..'))).height).toBeGreaterThanOrEqual(390 / 2);
  for (const name of ['udahan', 'lewat', 'benar']) {
    const { y, height } = await boxOf(button(page, name));
    expect(height, name).toBeGreaterThanOrEqual(44);
    expect(y + height, name).toBeLessThanOrEqual(390);
  }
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
  await expect(page.getByText('↓ atau spasi: benar · ↑: lewat · esc: udahan')).toBeVisible();
  await expect(page.getByText('klik layar atau pencet enter buat mulai', { exact: true })).toBeVisible();
  // Nobody misses a sensor on a laptop.
  await expect(page.getByText('sensor gak kebaca, pake tombol aja')).toHaveCount(0);
});
