import { type Page, expect } from '@playwright/test';
import { FRAMES, SETTLE, button, centreOf, goOn, holdStore, newCard, openSetup, reloadStored, settle, stored, test } from './play-support';

const OTHER = 'deck disimpen di perangkat ini. browser bisa ngapus data situs kalo penyimpanan lagi sempit. kalo dipasang, lebih awet.';
const IOS =
  'deck disimpen di HP ini. kalo mainnya dari browser, Safari bisa ngapus datanya abis seminggu gak dibuka. kalo dari ikon di Home Screen, aman.';
const IOS_SEPARATE =
  'Safari sama aplikasi di Home Screen nyimpennya misah. deck yang udah dibikin di Safari gak ikut pindah.';
const IOS_HOW = 'caranya:';
const IOS_STEPS = [
  'pencet tombol Share. kalo gak keliatan, ada di menu halaman di sebelah kolom alamat.',
  'pilih Add to Home Screen.',
  'biarin "Open as Web App" nyala.',
  'terus pencet Add.',
];

const message = (page: Page) => page.getByRole('heading', { level: 1, name: 'pasang dulu, biar deck lu awet', exact: true });

const editorTitle = (page: Page) => page.getByRole('heading', { level: 1, name: 'deck 1 Jan 2026', exact: true });

async function expectEditor(page: Page) {
  await expect(newCard(page)).toBeVisible();
  await expect(message(page)).toHaveCount(0);
}

test('the first bikin deck in a tab explains installing, once', async ({ page }) => {
  await openSetup(page);
  await button(page, 'bikin deck').click();
  await expect(message(page)).toBeFocused();
  await expect(page.getByText(OTHER, { exact: true })).toBeVisible();
  await expect(page.getByText('misah')).toHaveCount(0);
  await expect(page.getByText(IOS_HOW)).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveText(['lanjut di sini aja']);
  await expect(newCard(page)).toHaveCount(0);
  await goOn(page, 'lanjut di sini aja');
  await expectEditor(page);
  await expect(editorTitle(page)).toBeFocused();

  await goOn(page, 'balik');
  await button(page, 'bikin deck').click();
  await expectEditor(page);

  await reloadStored(page);
  await button(page, 'bikin deck').click();
  await expectEditor(page);
});

test('a double tap does not skip the message, nor leave the editor behind it', async ({ page }) => {
  await openSetup(page);
  await offerInstall(page);
  await button(page, 'bikin deck').click();
  await button(page, 'pasang').click();
  await button(page, 'lanjut di sini aja').click();
  await page.clock.runFor(SETTLE - 1);
  await button(page, 'pasang').click();
  await button(page, 'lanjut di sini aja').click();
  await expect(message(page)).toBeVisible();
  expect(await prompts(page)).toBe(0);

  await page.clock.runFor(1);
  await button(page, 'lanjut di sini aja').click();
  await expectEditor(page);
  for (const name of ['selesai', 'balik']) await button(page, name).click();
  await page.clock.runFor(SETTLE - 1);
  for (const name of ['selesai', 'balik']) await button(page, name).click();
  await expectEditor(page);

  await page.clock.runFor(1);
  await button(page, 'selesai').click();
  await expect(button(page, 'bikin deck')).toBeVisible();
  await expect(newCard(page)).toHaveCount(0);
});

test('a reload in the middle of the message does not bring it back', async ({ page }) => {
  await openSetup(page);
  await button(page, 'bikin deck').click();
  await expect(message(page)).toBeVisible();
  await expect.poll(() => stored(page, 'hub.installNudge')).toBe(true);
  await page.reload();
  await button(page, 'bikin deck').click();
  await expectEditor(page);
});

// The browser's offer to install, which counts how often it is shown and is answered by `answerOffer`.
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    Reflect.set(window, 'prompts', 0);
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => {
        Reflect.set(window, 'prompts', Reflect.get(window, 'prompts') + 1);
        return Promise.resolve();
      },
      userChoice: new Promise((resolve) => {
        Reflect.set(window, 'answer', () => resolve({ outcome: 'dismissed' }));
      }),
    });
    window.dispatchEvent(offer);
  });
}

const prompts = (page: Page) => page.evaluate(() => Reflect.get(window, 'prompts'));
const answerOffer = (page: Page) => page.evaluate(() => Reflect.get(window, 'answer')());

test("pasang shows the browser's own offer", async ({ page }) => {
  await openSetup(page);
  await offerInstall(page);
  await button(page, 'bikin deck').click();
  await expect(button(page, 'lanjut di sini aja')).toBeVisible();
  expect(await prompts(page)).toBe(0);
  await settle(page);
  await button(page, 'pasang').dblclick();
  expect(await prompts(page)).toBe(1);
  await expect(button(page, 'pasang')).toBeDisabled();
  // The second click has not opened the editor: only the answer does.
  await expect(message(page)).toBeVisible();
  await expect(newCard(page)).toHaveCount(0);
  await answerOffer(page);
  await expectEditor(page);
  await expect(editorTitle(page)).toBeFocused();
  expect(await prompts(page)).toBe(1);
});

test('an answer that comes after lanjut leaves the editor alone', async ({ page }) => {
  await openSetup(page);
  await offerInstall(page);
  await button(page, 'bikin deck').click();
  await goOn(page, 'pasang');
  await goOn(page, 'lanjut di sini aja');
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await goOn(page, 'selesai');
  await answerOffer(page);
  await page.clock.runFor(FRAMES);
  await expect(button(page, 'bikin deck')).toBeVisible();
  await expect(newCard(page)).toHaveCount(0);
});

const installLink = (page: Page) => button(page, 'pasang aplikasinya');

test('the setup has no install link without an offer', async ({ page }) => {
  await openSetup(page);
  await expect(button(page, 'bikin deck')).toBeVisible();
  await expect(installLink(page)).toHaveCount(0);
});

test("the setup's link shows the browser's offer and goes away with it", async ({ page }) => {
  await openSetup(page);
  await expect(installLink(page)).toHaveCount(0);
  await offerInstall(page);
  await expect(installLink(page)).toBeVisible();
  expect(await prompts(page)).toBe(0);

  await installLink(page).click();
  expect(await prompts(page)).toBe(1);
  await expect(installLink(page)).toHaveCount(0);
  await expect(button(page, 'bikin deck')).toBeFocused();
  await expect(message(page)).toHaveCount(0);
});

// Call before the page is opened.
async function runInstalled(page: Page) {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = real(query);
      if (query === '(display-mode: standalone)') Object.defineProperty(list, 'matches', { value: true });
      return list;
    };
  });
}

const NO_DECK = 'belom ada. bikin sendiri, isinya terserah lu.';
const NO_DECK_INSTALLED =
  'belom ada. deck yang lu bikin di Safari gak ikut ke sini: bagiin dari sana lewat file, terus masukin di sini.';

test('the installed app never shows it', async ({ page }) => {
  await runInstalled(page);
  await openSetup(page);
  // Only on iOS does the installed app have a storage of its own.
  await expect(page.getByText(NO_DECK, { exact: true })).toBeVisible();
  await offerInstall(page);
  await expect(installLink(page)).toHaveCount(0);
  await button(page, 'bikin deck').click();
  await expectEditor(page);
});

test('an offer that comes during fullscreen still shows the link', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = real(query);
      if (query === '(display-mode: fullscreen)') {
        Object.defineProperty(list, 'matches', { get: () => Reflect.get(window, 'fullscreen') === true });
      }
      return list;
    };
  });
  await openSetup(page);
  await page.evaluate(() => Reflect.set(window, 'fullscreen', true));
  await offerInstall(page);
  await expect(installLink(page)).toBeVisible();
});

test('bikin deck does not wait for a slow answer', async ({ page, context }) => {
  await page.goto('/jidatan/');
  await expect(button(page, 'bikin deck')).toBeVisible();
  const release = await holdStore(context, 'kv');
  await page.reload();
  await button(page, 'bikin deck').click();
  await expectEditor(page);
  await release();
});

test.describe('on an iPhone', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  });

  test('the installed app says where the decks made in Safari are', async ({ page }) => {
    await runInstalled(page);
    await openSetup(page);
    await expect(page.getByText(NO_DECK_INSTALLED, { exact: true })).toBeVisible();
    await expect(page.getByText(NO_DECK, { exact: true })).toHaveCount(0);
  });

  test('Safari itself says that there is no deck yet', async ({ page }) => {
    await openSetup(page);
    await expect(page.getByText(NO_DECK, { exact: true })).toBeVisible();
    await expect(page.getByText(NO_DECK_INSTALLED, { exact: true })).toHaveCount(0);
  });

  test('an iPhone gets the Safari text', async ({ page }) => {
    await openSetup(page);
    await button(page, 'bikin deck').click();
    await expect(page.getByText(IOS, { exact: true })).toBeVisible();
    await expect(page.getByText(IOS_SEPARATE, { exact: true })).toBeVisible();
    await expect(page.getByText(IOS_HOW, { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByRole('listitem')).toHaveText(IOS_STEPS);
    await expect(page.getByText(OTHER)).toHaveCount(0);
    await expect(button(page, 'pasang')).toHaveCount(0);
  });

  test("the setup's link opens the steps and leads back to the setup", async ({ page }) => {
    await openSetup(page);
    await installLink(page).click();
    await expect(message(page)).toBeFocused();
    await expect(page.locator('main p')).toHaveText([IOS, IOS_SEPARATE, IOS_HOW]);
    await expect(page.getByRole('main').getByRole('listitem')).toHaveText(IOS_STEPS);
    await goOn(page, 'lanjut di sini aja');
    await expect(installLink(page)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Jidatan', exact: true })).toBeFocused();
    await expect(newCard(page)).toHaveCount(0);
  });

  test('a double tap on lanjut di sini aja does not pick a deck', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await openSetup(page);
    await installLink(page).click();
    await settle(page);
    const place = await centreOf(button(page, 'lanjut di sini aja'));
    await page.mouse.click(...place);
    await expect(installLink(page)).toBeVisible();
    // The second tap lands on what is there now.
    const row = page.getByRole('list', { name: 'deck bawaan', exact: true }).getByRole('listitem').filter({
      has: page.locator('label:hover'),
    });
    await expect(row).toHaveCount(1);
    const box = row.getByRole('checkbox');
    await page.mouse.click(...place);
    await expect(box).not.toBeChecked();
    await page.clock.runFor(SETTLE - 1);
    await page.mouse.click(...place);
    await expect(box).not.toBeChecked();
    await expect(button(page, 'mulai')).toBeDisabled();

    await page.clock.runFor(1);
    await page.mouse.click(...place);
    await expect(box).toBeChecked();
    await expect(button(page, 'mulai')).toBeEnabled();
  });

  test("the steps opened from the setup's link count as seen", async ({ page }) => {
    await openSetup(page);
    await installLink(page).click();
    await goOn(page, 'lanjut di sini aja');
    await button(page, 'bikin deck').click();
    await expectEditor(page);
    await expect.poll(() => stored(page, 'hub.installNudge')).toBe(true);
  });

  test('the steps count as seen when the stored answer comes after them', async ({ page, context }) => {
    await page.goto('/jidatan/');
    await expect(installLink(page)).toBeVisible();
    const release = await holdStore(context, 'kv');
    await page.reload();
    await installLink(page).click();
    await goOn(page, 'lanjut di sini aja');
    await release();
    // Stored after the answer was read, so that is in by now.
    await expect.poll(() => stored(page, 'hub.installNudge')).toBe(true);
    await button(page, 'bikin deck').click();
    await expectEditor(page);
  });
});
