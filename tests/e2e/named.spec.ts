import { type Page, expect } from '@playwright/test';
import {
  KILAS,
  addPlayers,
  answerSwitch,
  button,
  card,
  deckBox,
  expectPhase,
  holdStore,
  namedSwitch,
  openPlayers,
  openSettings,
  openSetup,
  passCountdown,
  passCover,
  playerField,
  stage,
  startNamedSession,
  stored,
  test,
} from './play-support';

const NAMES = ['Ani', 'Budi', 'Citra'];

const names = (page: Page) => page.getByRole('list', { name: 'siapa aja yang main' }).getByRole('listitem');
const status = (page: Page) => page.getByRole('status').filter({ hasText: /\S/ });
const remove = (page: Page, name: string) => button(page, `hapus ${name}`);

async function expectNames(page: Page, expected: readonly string[]) {
  await expect(names(page)).toHaveCount(expected.length);
  for (const [index, name] of expected.entries()) await expect(names(page).nth(index)).toContainText(name);
}

// The setting is stored, so the setup comes back with "lanjut".
async function reloadToPlayers(page: Page) {
  await page.reload();
  await button(page, 'lanjut').click();
  await expect(playerField(page)).toBeVisible();
}

test('players take turns', async ({ page }) => {
  await startNamedSession(page, NAMES);
  await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
  await stage(page).click();
  await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(page.getByText('klik layar atau pencet enter, terus giliran Budi', { exact: true })).toBeVisible();

  await stage(page).click();
  await expectPhase(page, 'siap');
  await expect(page.getByText('giliran Budi', { exact: true })).toBeVisible();
  await stage(page).click();
  const passed = await passCountdown(page);
  await button(page, 'lewat').click();
  await page.clock.runFor(KILAS);
  // No answer and no handing over in between: the phone stays with Budi.
  expect(await passCover(page)).not.toBe(passed);

  await page.clock.runFor(60_000);
  await expect(page.getByText('WAKTU ABIS', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(page.getByText('klik layar atau pencet enter, terus giliran Citra', { exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('giliran Citra', { exact: true })).toBeVisible();

  await button(page, 'udahan').click();
  await button(page, 'main lagi').click();
  await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
  await button(page, 'udahan').click();
  await button(page, 'balik').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeFocused();
  await expect(button(page, 'lanjut')).toBeVisible();
});

test('names are checked', async ({ page }) => {
  const alert = page.getByRole('alert');
  const refuse = async (name: string, reason: string, kept: readonly string[]) => {
    await playerField(page).fill(name);
    await expect(alert).toHaveCount(0);
    await button(page, 'tambah').click();
    await expect(alert).toHaveText(reason);
    await expect(playerField(page)).toHaveValue(name);
    await expect(playerField(page)).toBeFocused();
    await expectNames(page, kept);
  };

  await openSetup(page);
  await openPlayers(page);
  await refuse('', 'namanya masih kosong.', []);
  await refuse('x'.repeat(21), 'kepanjangan. paling banyak 20 huruf.', []);
  await addPlayers(page, ['Ani']);
  await expect(playerField(page)).toBeFocused();
  await expect(alert).toHaveCount(0);
  await refuse('ani', 'nama itu udah ada.', ['Ani']);
  await expect(status(page)).toHaveText('minimal 2 pemain');
  await expect(button(page, 'mulai')).toBeDisabled();

  const twelve = ['Ani', ...Array.from({ length: 11 }, (_, index) => `pemain ${index + 2}`)];
  await addPlayers(page, twelve.slice(1));
  await expect(status(page)).toHaveText('12 pemain');
  await expect(button(page, 'mulai')).toBeEnabled();
  await refuse('Zaki', 'paling banyak 12 pemain.', twelve);
});

test('names are remembered', async ({ page }) => {
  await page.goto('/jidatan/');
  await openPlayers(page);
  await addPlayers(page, NAMES);
  await expect.poll(() => stored(page, 'jidatan.players')).toEqual(NAMES);
  await reloadToPlayers(page);
  await expectNames(page, NAMES);

  await remove(page, 'Budi').click();
  await expect.poll(() => stored(page, 'jidatan.players')).toEqual(['Ani', 'Citra']);
  await reloadToPlayers(page);
  await expectNames(page, ['Ani', 'Citra']);
});

test('the focus follows the screens and the removed names', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await expect(page.getByRole('heading', { level: 1, name: 'siapa aja yang main' })).toBeFocused();
  await addPlayers(page, NAMES);
  await remove(page, 'Budi').click();
  await expect(remove(page, 'Citra')).toBeFocused();
  await remove(page, 'Citra').click();
  await expect(remove(page, 'Ani')).toBeFocused();
  await remove(page, 'Ani').click();
  await expect(playerField(page)).toBeFocused();
  await button(page, 'balik').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeFocused();
});

test('a name typed without adding it still plays', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await addPlayers(page, ['Ani', 'Budi']);
  await playerField(page).fill('budi');
  await button(page, 'mulai').click();
  await expect(page.getByRole('alert')).toHaveText('nama itu udah ada.');
  await expect(playerField(page)).toBeFocused();

  await playerField(page).fill('Citra');
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
  await expect.poll(() => stored(page, 'jidatan.players')).toEqual(NAMES);
});

test('without a card it cannot start', async ({ page }) => {
  await openSetup(page);
  await openSettings(page);
  await namedSwitch(page).check();
  await expect(status(page)).toHaveText('belom ada deck. kartunya bisa dari pemain.');
  await button(page, 'lanjut').click();
  await expect(status(page)).toHaveText('minimal 2 pemain');
  await addPlayers(page, ['Ani', 'Budi']);
  await expect(status(page)).toHaveText('belom ada kartu. pilih deck dulu.');
  await expect(button(page, 'mulai')).toBeDisabled();
});

test('the answer always shows with names', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await button(page, 'balik').click();
  await openSettings(page);
  await expect(answerSwitch(page)).not.toBeChecked();
  await expect(answerSwitch(page)).toHaveAccessibleDescription(/jawabannya selalu ditampilin/);
  await button(page, 'lanjut').click();
  await addPlayers(page, ['Ani', 'Budi']);
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
  await stage(page).click();
  const shown = await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(card(page)).toHaveText(shown);
});

test('turning names off plays as before', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await addPlayers(page, ['Ani', 'Budi']);
  await button(page, 'balik').click();
  await openSettings(page);
  await namedSwitch(page).uncheck();
  await expect(answerSwitch(page)).not.toHaveAccessibleDescription(/jawabannya selalu ditampilin/);
  await expect(button(page, 'lanjut')).toHaveCount(0);
  await expect(deckBox(page, /Jajan Mulu/)).toBeChecked();
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
  await expect(page.getByText(/^giliran /)).toHaveCount(0);
});

test.describe('names that load late', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/jidatan/');
    await openPlayers(page);
    await addPlayers(page, NAMES);
    await expect.poll(() => stored(page, 'jidatan.players')).toEqual(NAMES);
  });

  test('are still used', async ({ page, context }) => {
    const release = await holdStore(context, 'kv');
    await page.reload();
    await openPlayers(page);
    await expectNames(page, []);
    await release();
    await expectNames(page, NAMES);
  });

  test('leave newer names alone', async ({ page, context }) => {
    const release = await holdStore(context, 'kv');
    await page.reload();
    await openPlayers(page);
    await addPlayers(page, ['Dodi']);
    await release();
    await expect.poll(() => stored(page, 'jidatan.players')).toEqual(['Dodi']);
    await expectNames(page, ['Dodi']);
  });
});
