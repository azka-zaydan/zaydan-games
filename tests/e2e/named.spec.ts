import { type Page, expect } from '@playwright/test';
import { PRESETS } from '../../src/presets';
import {
  CREDITED,
  FRAMES,
  KILAS,
  SETTLE,
  addPlayers,
  answerSwitch,
  boxOf,
  button,
  card,
  cardsChoice,
  centreOf,
  deckBox,
  expectPhase,
  expectTotals,
  goOn,
  holdSensors,
  holdStore,
  namedSwitch,
  openPlayers,
  openSettings,
  openSetup,
  passCountdown,
  passCover,
  playerField,
  refuseDeckSaves,
  reloadStored,
  settle,
  stage,
  startNamedSession,
  startSession,
  stored,
  tapReady,
  test,
  timerShare,
  writesDone,
} from './play-support';

const NAMES = ['Ani', 'Budi', 'Citra'];

const names = (page: Page) => page.getByRole('list', { name: 'siapa aja yang main' }).getByRole('listitem');
const status = (page: Page) => page.getByRole('status').filter({ hasText: /\S/ });
const scores = (page: Page) => page.getByRole('list', { name: 'skor', exact: true });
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
  await tapReady(page);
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

  await goOn(page, 'udahan');
  await goOn(page, 'main lagi');
  await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
  await goOn(page, 'udahan');
  await goOn(page, 'balik');
  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeFocused();
  await expect(button(page, 'lanjut')).toBeVisible();
});

test('a double tap on an answer does not skip the ready screen of the next player', async ({ page }) => {
  await startNamedSession(page, NAMES);
  await guessCard(page);
  await stage(page).click();
  await expect(page.getByText('giliran Budi', { exact: true })).toBeVisible();
  await stage(page).click();
  await page.clock.runFor(SETTLE - 1);
  await stage(page).click();
  await expectPhase(page, 'siap');

  await page.clock.runFor(1);
  await stage(page).click();
  await expectPhase(page, 'hitung');
});

test('lewat does not refill the time', async ({ page }) => {
  await startNamedSession(page, NAMES);
  await stage(page).click();
  await passCountdown(page);
  expect(await timerShare(page)).toBeGreaterThan(0.99);
  await page.clock.runFor(15_000);
  await button(page, 'lewat').click();
  await page.clock.runFor(KILAS);
  await passCover(page);
  expect(await timerShare(page)).toBeCloseTo(0.75, 1);

  await page.clock.runFor(45_000);
  await expect(page.getByText('WAKTU ABIS', { exact: true })).toBeVisible();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(page.getByText('klik layar atau pencet enter, terus giliran Budi', { exact: true })).toBeVisible();
});

test('lewat at the end of a turn is named on the answer', async ({ page }) => {
  await startNamedSession(page, NAMES);
  await stage(page).click();
  const shown = await passCountdown(page);
  await page.clock.runFor(57_000);
  await button(page, 'lewat').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  await expect(card(page)).toHaveText(shown);
  await expect(page.getByText('lewat', { exact: true })).toBeVisible();
  await expect(page.getByText('klik layar atau pencet enter, terus giliran Budi', { exact: true })).toBeVisible();
});

// From `siap` to the answer, with the card guessed.
async function guessCard(page: Page): Promise<string> {
  await tapReady(page);
  const text = await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await expectPhase(page, 'jawaban');
  return text;
}

// Ani guesses one, Budi passes one and runs out of time on the next, Ani guesses another.
async function playToRecap(page: Page): Promise<string[]> {
  const played = [await guessCard(page)];
  await stage(page).click();
  await tapReady(page);
  played.push(await passCountdown(page));
  await button(page, 'lewat').click();
  await page.clock.runFor(KILAS);
  played.push(await passCover(page));
  await page.clock.runFor(60_000 + KILAS);
  await expectPhase(page, 'jawaban');
  await stage(page).click();
  await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
  played.push(await guessCard(page));
  await button(page, 'udahan').click();
  await expectTotals(page, 2, 1, 1);
  return played;
}

test('the recap scores each player', async ({ page }) => {
  await startNamedSession(page, ['Ani', 'Budi']);
  const played = await playToRecap(page);
  await expect(page.getByRole('heading', { level: 2, name: 'skor', exact: true })).toBeVisible();
  const rows = scores(page).getByRole('listitem');
  await expect(rows).toHaveText(['Ani 2 ketebak', 'Budi 0 ketebak 1 lewat 1 waktu abis']);

  const outcomes = ['Ani ketebak', 'Budi lewat', 'Budi waktu abis', 'Ani ketebak'];
  for (const [index, text] of played.entries()) {
    const row = page.getByRole('listitem').filter({ hasText: text, hasNotText: CREDITED });
    await expect(row).toHaveText(`${text} ${outcomes[index]}`);
  }
});

test('the best score comes first', async ({ page }) => {
  await startNamedSession(page, ['Ani', 'Budi']);
  await stage(page).click();
  await passCountdown(page);
  await page.clock.runFor(60_000 + KILAS);
  await expectPhase(page, 'jawaban');
  await stage(page).click();
  await guessCard(page);
  await button(page, 'udahan').click();
  await expect(scores(page).getByRole('listitem')).toHaveText(['Budi 1 ketebak', 'Ani 0 ketebak 1 waktu abis']);
});

test('main lagi keeps the players', async ({ page }) => {
  await startNamedSession(page, ['Ani', 'Budi']);
  for (const again of ['main lagi', 'yang belom ketebak aja']) {
    await guessCard(page);
    await stage(page).click();
    await expect(page.getByText('giliran Budi', { exact: true })).toBeVisible();
    await tapReady(page);
    await passCountdown(page);
    await page.clock.runFor(60_000 + KILAS);
    await expectPhase(page, 'jawaban');
    await button(page, 'udahan').click();
    await goOn(page, again);
    await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
  }
});

test('a recap without names is unchanged', async ({ page }) => {
  await startSession(page);
  await stage(page).click();
  const text = await passCountdown(page);
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
  await button(page, 'udahan').click();
  await expectTotals(page, 1, 0, 0);
  await expect(page.getByText('skor', { exact: true })).toHaveCount(0);
  await expect(button(page, 'isi kartu baru')).toHaveCount(0);
  const row = page.getByRole('listitem').filter({ hasText: text, hasNotText: CREDITED });
  await expect(row.locator('span')).toHaveText([text, 'ketebak']);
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
  await cardsChoice(page, 'gak nulis').check();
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
  await settle(page);
  await remove(page, 'Citra').click();
  await expect(remove(page, 'Ani')).toBeFocused();
  await settle(page);
  await remove(page, 'Ani').click();
  await expect(playerField(page)).toBeFocused();
  await button(page, 'balik').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeFocused();
});

test('a double tap on hapus removes one player', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await addPlayers(page, [...NAMES, 'Dedi']);
  const place = await centreOf(remove(page, 'Ani'));
  await page.mouse.click(...place);
  await expect(remove(page, 'Budi')).toBeFocused();
  // The second tap lands on the row that moved up.
  expect(await centreOf(remove(page, 'Budi'))).toEqual(place);
  await page.mouse.click(...place);
  await page.clock.runFor(SETTLE - 1);
  await page.mouse.click(...place);
  await expectNames(page, ['Budi', 'Citra', 'Dedi']);

  await page.clock.runFor(1);
  await page.mouse.click(...place);
  await expectNames(page, ['Citra', 'Dedi']);
});

test('balik calls off a start that waits for the sensors', async ({ page }) => {
  const allow = await holdSensors(page);
  await openSetup(page);
  await openPlayers(page);
  await cardsChoice(page, 'gak nulis').check();
  await addPlayers(page, ['Ani', 'Budi']);
  await goOn(page, 'mulai');
  await button(page, 'balik').click();
  await allow();
  await page.clock.runFor(FRAMES);
  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeVisible();
  await expect(stage(page)).toHaveCount(0);

  // The next start is a new one.
  await goOn(page, 'lanjut');
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
});

test('a double tap on balik does not go past the setup', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  const place = await centreOf(button(page, 'balik'));
  await settle(page);
  await page.mouse.click(...place);
  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeFocused();
  // The second tap lands on what is there now.
  const box = await boxOf(page.getByRole('link', { name: 'game lain', exact: true }));
  expect(place[0]).toBeGreaterThan(box.x);
  expect(place[0]).toBeLessThan(box.x + box.width);
  expect(place[1]).toBeGreaterThan(box.y);
  expect(place[1]).toBeLessThan(box.y + box.height);
  await page.mouse.click(...place);
  await page.clock.runFor(SETTLE - 1);
  await page.mouse.click(...place);
  await page.clock.runFor(1);
  await expect(button(page, 'bikin deck')).toBeVisible();
  await expect(page).toHaveURL('/jidatan/');

  await page.mouse.click(...place);
  await expect(page).toHaveURL('/');
});

test('a double tap on lanjut does not go past the names', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await cardsChoice(page, 'gak nulis').check();
  await addPlayers(page, ['Ani', 'Budi']);
  await goOn(page, 'balik');
  await goOn(page, 'lanjut');
  await button(page, 'mulai').click();
  await expect(playerField(page)).toBeVisible();
  await expect(stage(page)).toHaveCount(0);

  await cardsChoice(page, '3 kartu').check();
  await goOn(page, 'balik');
  await goOn(page, 'lanjut');
  await button(page, 'lanjut').click();
  await expect(playerField(page)).toBeVisible();
  await goOn(page, 'lanjut');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('oper HP ke Ani');
});

test('a name typed without adding it still plays', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await cardsChoice(page, 'gak nulis').check();
  await addPlayers(page, ['Ani']);
  await playerField(page).fill('ani');
  await expect(status(page)).toHaveText('minimal 2 pemain');
  await expect(button(page, 'mulai')).toBeDisabled();
  await playerField(page).fill('Budi');
  await expect(status(page)).toHaveText('2 pemain');
  await goOn(page, 'mulai');
  await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
  await expect.poll(() => stored(page, 'jidatan.players')).toEqual(['Ani', 'Budi']);
  await guessCard(page);
  await stage(page).click();
  await expect(page.getByText('giliran Budi', { exact: true })).toBeVisible();
});

test('a typed name that is refused keeps the names open', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await cardsChoice(page, 'gak nulis').check();
  await addPlayers(page, ['Ani', 'Budi']);
  await playerField(page).fill('budi');
  await goOn(page, 'mulai');
  await expect(page.getByRole('alert')).toHaveText('nama itu udah ada.');
  await expect(playerField(page)).toBeFocused();

  await playerField(page).fill('Citra');
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await expect.poll(() => stored(page, 'jidatan.players')).toEqual(NAMES);
});

test('without a card it cannot start', async ({ page }) => {
  await openSetup(page);
  await openSettings(page);
  await namedSwitch(page).check();
  await expect(status(page)).toHaveText('belom ada deck. kartunya bisa dari pemain.');
  await goOn(page, 'lanjut');
  await cardsChoice(page, 'gak nulis').check();
  await expect(status(page)).toHaveText('minimal 2 pemain');
  await addPlayers(page, ['Ani', 'Budi']);
  await expect(status(page)).toHaveText('belom ada kartu. pilih deck dulu.');
  await expect(button(page, 'mulai')).toBeDisabled();
});

test('the answer always shows with names', async ({ page }) => {
  await openSetup(page);
  await openPlayers(page);
  await goOn(page, 'balik');
  await openSettings(page);
  await expect(answerSwitch(page)).not.toBeChecked();
  await expect(answerSwitch(page)).toHaveAccessibleDescription(/jawabannya selalu ditampilin/);
  await goOn(page, 'lanjut');
  await cardsChoice(page, 'gak nulis').check();
  await addPlayers(page, ['Ani', 'Budi']);
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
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
  await goOn(page, 'balik');
  await openSettings(page);
  await namedSwitch(page).uncheck();
  await expect(answerSwitch(page)).not.toHaveAccessibleDescription(/jawabannya selalu ditampilin/);
  await expect(button(page, 'lanjut')).toHaveCount(0);
  await expect(deckBox(page, /Jajan Mulu/)).toBeChecked();
  await goOn(page, 'mulai');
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

test.describe('secret cards', () => {
  const ANI = ['rahasia a1', 'rahasia a2', 'rahasia a3'];
  const BUDI = ['rahasia b1', 'rahasia b2', 'rahasia b3'];
  const CITRA = ['rahasia c1', 'rahasia c2', 'rahasia c3'];
  const WRITTEN = 'permainan terakhir'; // the deck that holds what was written last
  const KEPT = 'main 1 Jan 2026'; // that deck once it is kept, by the clock of `openSetup`
  const NOTE = `kartu tulisan kalian ada di deck "${WRITTEN}". kalo ada yang nulis kartu lagi, deck itu ketimpa.`;

  const heading = (page: Page) => page.getByRole('heading', { level: 1 });
  const secretField = (page: Page) => page.getByRole('textbox', { name: 'kartu buat ditebak yang lain', exact: true });
  const ownRows = (page: Page) => page.getByRole('list', { name: 'deck lu', exact: true }).getByRole('listitem');
  const ownRow = (page: Page, name: string) => ownRows(page).filter({ hasText: name });

  // How many cards each stored deck holds, smallest first.
  const storedDeckSizes = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<number[]>((resolve, reject) => {
          const opening = indexedDB.open('zaydan-games');
          opening.onerror = () => reject(opening.error);
          opening.onsuccess = () => {
            const reading = opening.result.transaction('decks').objectStore('decks').getAll();
            reading.onerror = () => reject(reading.error);
            reading.onsuccess = () => {
              opening.result.close();
              resolve((reading.result as { cards: unknown[] }[]).map((deck) => deck.cards.length).sort((a, b) => a - b));
            };
          };
        }),
    );

  // From a fresh setup to the first hand-over screen: no deck ticked, three cards each.
  async function openEntry(page: Page) {
    await openSetup(page);
    await openSettings(page);
    await namedSwitch(page).check();
    await goOn(page, 'lanjut');
    await addPlayers(page, ['Ani', 'Budi']);
    await cardsChoice(page, '3 kartu').check();
    await goOn(page, 'lanjut');
  }

  async function takePhone(page: Page, name: string) {
    await expect(heading(page)).toHaveText(`oper HP ke ${name}`);
    await expect(heading(page)).toBeFocused();
    await goOn(page, `gua ${name}, mulai nulis`);
  }

  async function writeCards(page: Page, name: string, cards: readonly string[]) {
    await takePhone(page, name);
    for (const [index, text] of cards.entries()) {
      await expect(heading(page)).toHaveText(`${name}, kartu ${index + 1} dari ${cards.length}`);
      await expect(index === 0 ? heading(page) : secretField(page)).toBeFocused();
      await expect(secretField(page)).toHaveValue('');
      await secretField(page).fill(text);
      await secretField(page).press('Enter');
    }
  }

  // From the last screen of the entry to the recap, without a card coming out.
  async function playNone(page: Page) {
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
  }

  // A round of Ani and Budi, played, and back on the setup.
  async function playFirstRound(page: Page) {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await playNone(page);
    await goOn(page, 'balik');
  }

  // From the setup to a new round with a third player, so it holds more cards than the first one.
  async function writeSecondRound(page: Page) {
    await goOn(page, 'lanjut');
    await addPlayers(page, ['Citra']);
    await goOn(page, 'lanjut');
    await writeCards(page, 'Ani', ['lain a1', 'lain a2', 'lain a3']);
    await writeCards(page, 'Budi', ['lain b1', 'lain b2', 'lain b3']);
    await writeCards(page, 'Citra', CITRA);
  }

  // Neither in the text of the page nor in any attribute; what a field holds is checked apart from that.
  async function expectClosed(page: Page, cards: readonly string[]) {
    const html = await page.content();
    for (const text of cards) expect(html).not.toContain(text);
  }

  test('everyone writes, nobody gets their own', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await expect(heading(page)).toBeFocused();
    await expect(page.getByText('6 kartu siap dimainin', { exact: true })).toBeVisible();
    await goOn(page, 'mulai');
    const got: Record<string, string[]> = { Ani: [], Budi: [] };
    for (const name of ['Ani', 'Budi', 'Ani', 'Budi', 'Ani', 'Budi']) {
      await expect(page.getByText(`giliran ${name}`, { exact: true })).toBeVisible();
      got[name].push(await guessCard(page));
      await stage(page).click();
    }
    await expectTotals(page, 6, 0, 0);
    expect(got.Ani.sort()).toEqual(BUDI);
    expect(got.Budi.sort()).toEqual(ANI);
  });

  test('what was written stays closed', async ({ page }) => {
    await openEntry(page);
    await takePhone(page, 'Ani');
    for (const text of ANI) {
      await expect(secretField(page)).toHaveValue('');
      await expectClosed(page, ANI);
      await secretField(page).fill(text);
      await button(page, 'simpen').click();
    }
    await expect(heading(page)).toHaveText('oper HP ke Budi');
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expectClosed(page, ANI);
    await writeCards(page, 'Budi', BUDI);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expectClosed(page, [...ANI, ...BUDI]);

    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await goOn(page, 'balik');
    await expect(heading(page)).toHaveText('Jidatan');
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRows(page)).toContainText(WRITTEN);
    await expect(ownRows(page)).toContainText('6 kartu');
    await expect(deckBox(page, WRITTEN)).not.toBeChecked();
    await expect(deckBox(page, WRITTEN)).toHaveAccessibleDescription('ketimpa kalo ada yang nulis kartu lagi.');
    await expectClosed(page, [...ANI, ...BUDI]);

    // It is an own deck like any other, also after a reload.
    await reloadStored(page);
    await expect(ownRows(page)).toContainText(WRITTEN);
  });

  test('a card is checked', async ({ page }) => {
    const alert = page.getByRole('alert');
    const refuse = async (text: string, reason: string) => {
      await secretField(page).fill(text);
      await expect(alert).toHaveCount(0);
      await button(page, 'simpen').click();
      await expect(alert).toHaveText(reason);
      await expect(secretField(page)).toHaveValue(text);
      await expect(secretField(page)).toBeFocused();
    };

    await openEntry(page);
    await takePhone(page, 'Ani');
    await refuse('', 'kartunya masih kosong.');
    await refuse('x'.repeat(61), 'kepanjangan. paling banyak 60 huruf.');
    await expect(heading(page)).toHaveText('Ani, kartu 1 dari 3');
    await secretField(page).fill('rahasia a1');
    await secretField(page).press('Enter');
    await expect(heading(page)).toHaveText('Ani, kartu 2 dari 3');
    await refuse('Rahasia A1', 'lu udah nulis itu.');
    await expect(heading(page)).toHaveText('Ani, kartu 2 dari 3');
    for (const text of ['rahasia a2', 'rahasia a3']) {
      await secretField(page).fill(text);
      await secretField(page).press('Enter');
    }
    await takePhone(page, 'Budi');
    await secretField(page).fill('rahasia a1');
    await secretField(page).press('Enter');
    await expect(heading(page)).toHaveText('Budi, kartu 2 dari 3');
    await expect(alert).toHaveCount(0);
  });

  test('written cards mix with a ticked deck', async ({ page }) => {
    const jajan = PRESETS.find((preset) => preset.name === 'Jajan Mulu');
    if (!jajan) throw new Error('no such deck');
    await openSetup(page);
    await openPlayers(page);
    await addPlayers(page, ['Ani', 'Budi']);
    await cardsChoice(page, '3 kartu').check();
    await goOn(page, 'lanjut');
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    const count = 6 + jajan.cards.length;
    await expect(page.getByText(`${count} kartu siap dimainin`, { exact: true })).toBeVisible();
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await expect(page.getByText(`${count} kartu belom keluar`, { exact: true })).toBeVisible();
  });

  test('a card that two players wrote counts once', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', [ANI[0], BUDI[1], BUDI[2]]);
    await expect(page.getByText('5 kartu siap dimainin', { exact: true })).toBeVisible();
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await expect(page.getByText('5 kartu belom keluar', { exact: true })).toBeVisible();
  });

  test('the same cards from everyone cannot be played', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', ANI);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await expect(page.getByRole('alert')).toHaveText(
      'kartunya sama semua, jadi gak ada yang bisa nebak. batal, terus tulis ulang.',
    );
    await expect(page.getByText(/siap dimainin/)).toHaveCount(0);
    await expect(button(page, 'mulai')).toBeDisabled();

    await button(page, 'batal').click();
    await goOn(page, 'lanjut');
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await expect(page.getByText('6 kartu siap dimainin', { exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(button(page, 'mulai')).toBeEnabled();
  });

  test('batal throws the cards away', async ({ page }) => {
    await openEntry(page);
    await button(page, 'batal').click();
    await expect(heading(page)).toHaveText('siapa aja yang main');
    await goOn(page, 'lanjut');
    await writeCards(page, 'Ani', ANI);
    await takePhone(page, 'Budi');
    await secretField(page).fill('rahasia b1');
    await button(page, 'batal').click();
    await expect(heading(page)).toHaveText('siapa aja yang main');
    await expect(heading(page)).toBeFocused();
    await expectNames(page, ['Ani', 'Budi']);
    // Writing starts over with the first player.
    await goOn(page, 'lanjut');
    await expect(heading(page)).toHaveText('oper HP ke Ani');
    await button(page, 'batal').click();
    await goOn(page, 'balik');
    await expect(page.getByText('belom ada. bikin sendiri, isinya terserah lu.')).toBeVisible();
  });

  test('a double tap on batal does not go past the names', async ({ page }) => {
    await openEntry(page);
    const place = await centreOf(button(page, 'batal'));
    await page.mouse.click(...place);
    await expect(heading(page)).toHaveText('siapa aja yang main');
    // The second tap lands on what is there now.
    const box = await boxOf(button(page, 'balik'));
    expect(place[0]).toBeGreaterThan(box.x);
    expect(place[0]).toBeLessThan(box.x + box.width);
    expect(place[1]).toBeGreaterThan(box.y);
    expect(place[1]).toBeLessThan(box.y + box.height);
    await page.mouse.click(...place);
    await page.clock.runFor(SETTLE - 1);
    await page.mouse.click(...place);
    await expect(heading(page)).toHaveText('siapa aja yang main');

    await page.clock.runFor(1);
    await page.mouse.click(...place);
    await expect(heading(page)).toHaveText('Jidatan');
  });

  test('batal after the last card takes the deck away again', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await button(page, 'batal').click();
    await goOn(page, 'balik');
    await expect(page.getByText('belom ada. bikin sendiri, isinya terserah lu.')).toBeVisible();
    await reloadStored(page);
    await expect(page.getByText('belom ada. bikin sendiri, isinya terserah lu.')).toBeVisible();
  });

  test('batal also calls off a start that waits for the sensors', async ({ page }) => {
    const allow = await holdSensors(page);
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await goOn(page, 'mulai');
    await button(page, 'batal').click();
    await allow();
    await page.clock.runFor(FRAMES);
    await expect(heading(page)).toHaveText('siapa aja yang main');
    await expect(stage(page)).toHaveCount(0);
  });

  test('a double tap does not skip handing the phone over', async ({ page }) => {
    // Presses a button that has just come up, before and after it listens.
    const pressTwice = async (name: string, from: string, to: string) => {
      await button(page, name).click();
      await page.clock.runFor(SETTLE - 1);
      await button(page, name).click();
      await expect(heading(page)).toHaveText(from);
      await expect(stage(page)).toHaveCount(0);
      await page.clock.runFor(1);
      await button(page, name).click();
      if (to !== '') await expect(heading(page)).toHaveText(to);
    };
    const write = async (cards: readonly string[]) => {
      for (const text of cards) {
        await secretField(page).fill(text);
        await secretField(page).press('Enter');
      }
    };
    await openEntry(page);
    await pressTwice('gua Ani, mulai nulis', 'oper HP ke Ani', 'Ani, kartu 1 dari 3');
    await write(ANI);
    await pressTwice('gua Budi, mulai nulis', 'oper HP ke Budi', 'Budi, kartu 1 dari 3');
    await write(BUDI);
    await pressTwice('mulai', 'semua udah nulis', '');
    await expectPhase(page, 'siap');
  });

  test('no button of the recap takes the second tap of a double tap', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await playNone(page);
    for (const name of ['main lagi', 'isi kartu baru', 'yang belom ketebak aja', 'balik']) {
      await button(page, name).click();
      await page.clock.runFor(FRAMES);
      await expect(heading(page)).toHaveText('rekap');
    }
    await goOn(page, 'isi kartu baru');
    await expect(heading(page)).toHaveText('oper HP ke Ani');
  });

  test('isi kartu baru goes back to writing', async ({ page }) => {
    const jajan = PRESETS.find((preset) => preset.name === 'Jajan Mulu');
    if (!jajan) throw new Error('no such deck');
    const total = page.getByText(`${6 + jajan.cards.length} kartu siap dimainin`, { exact: true });
    await openSetup(page);
    await openPlayers(page);
    await addPlayers(page, ['Ani', 'Budi']);
    await cardsChoice(page, '3 kartu').check();
    await goOn(page, 'lanjut');
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await expect(total).toBeVisible();
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');

    // The same players and ticked decks, without the cards of the round before.
    await goOn(page, 'isi kartu baru');
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await expect(total).toBeVisible();
    await goOn(page, 'mulai');
    await expect(page.getByText('giliran Ani', { exact: true })).toBeVisible();
    await goOn(page, 'udahan');

    await goOn(page, 'isi kartu baru');
    await expect(heading(page)).toHaveText('oper HP ke Ani');
    await button(page, 'batal').click();
    await expect(heading(page)).toHaveText('siapa aja yang main');
    await expectNames(page, ['Ani', 'Budi']);
    await goOn(page, 'balik');
    // The second round took the place of the first.
    await expect(ownRows(page)).toHaveCount(1);
  });

  test('the next round replaces the written cards', async ({ page }) => {
    await playFirstRound(page);
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('6 kartu');

    await writeSecondRound(page);
    await playNone(page);
    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('9 kartu');
    await reloadStored(page);
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('9 kartu');
  });

  test('the recap keeps the round as a deck', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await playNone(page);
    await expect(page.getByText(NOTE, { exact: true })).toBeVisible();
    await expect(page.getByText(NOTE, { exact: true }).locator('bdi')).toHaveText(WRITTEN);
    // No card came out, so nothing on this recap may give one away.
    await expectClosed(page, [...ANI, ...BUDI]);

    await button(page, 'simpen jadi deck').click();
    const kept = page.getByRole('status').filter({ hasText: `kesimpen jadi deck "${KEPT}".` });
    await expect(kept).toHaveText(`kesimpen jadi deck "${KEPT}".`);
    await expect(kept.locator('bdi')).toHaveText(KEPT);
    await expect(kept).toBeFocused();
    await expect(page.getByText(NOTE, { exact: true })).toHaveCount(0);
    await expect(button(page, 'simpen jadi deck')).toHaveCount(0);

    // Another turn with the same cards still says so, and starts at its heading.
    await goOn(page, 'main lagi');
    await goOn(page, 'udahan');
    await expect(kept).toBeVisible();
    await expect(heading(page)).toBeFocused();

    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, KEPT)).toContainText('6 kartu');
    await expect(button(page, `ubah ${KEPT}`)).toBeVisible();
    await expectClosed(page, [...ANI, ...BUDI]);

    // The next written round has its own note again, and the kept deck stays.
    await writeSecondRound(page);
    await playNone(page);
    await expect(page.getByText(NOTE, { exact: true })).toBeVisible();
    await expect(page.getByText(/^kesimpen jadi deck/)).toHaveCount(0);
    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(2);
  });

  test('a session without written cards says nothing of the last round', async ({ page }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    await goOn(page, 'lanjut');
    await cardsChoice(page, 'gak nulis').check();
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await expect(button(page, 'main lagi')).toBeVisible();
    await expect(page.getByText(NOTE, { exact: true })).toHaveCount(0);
    await expect(button(page, 'simpen jadi deck')).toHaveCount(0);
  });

  test('calling a round off brings the one before it back', async ({ page }) => {
    await playFirstRound(page);
    await writeSecondRound(page);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await button(page, 'batal').click();
    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('6 kartu');
    await reloadStored(page);
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('6 kartu');
  });

  test('a ticked round is kept when the next one is written', async ({ page }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    await writeSecondRound(page);
    await expect(page.getByText('15 kartu siap dimainin', { exact: true })).toBeVisible();
    await playNone(page);
    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(2);
    await expect(ownRow(page, KEPT)).toContainText('6 kartu');
    await expect(deckBox(page, new RegExp(`^${KEPT}`))).toBeChecked();
    await expect(ownRow(page, WRITTEN)).toContainText('9 kartu');
    await expect(deckBox(page, /^permainan terakhir/)).not.toBeChecked();
    await expectClosed(page, [...ANI, ...BUDI, ...CITRA]);
  });

  test('a keep from the recap that cannot be saved leaves the round where it is', async ({ page }) => {
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await playNone(page);
    await refuseDeckSaves(page);

    await button(page, 'simpen jadi deck').click();
    await expect(page.getByRole('alert')).toHaveText('perubahan terakhir gagal kesimpen di perangkat ini.');
    await page.clock.runFor(FRAMES);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText(/^kesimpen jadi deck/)).toHaveCount(0);
    await expect(page.getByText(NOTE, { exact: true })).toBeVisible();
    await expect(button(page, 'simpen jadi deck')).toBeFocused();

    await goOn(page, 'balik');
    await expect(page.getByRole('alert')).toHaveText('perubahan terakhir gagal kesimpen di perangkat ini.');
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('6 kartu');
    await reloadStored(page);
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, WRITTEN)).toContainText('6 kartu');
  });

  test('a ticked round kept for the next one survives calling that off', async ({ page }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    await writeSecondRound(page);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await writesDone(page); // called off before the round is kept, both would stay
    await button(page, 'batal').click();
    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, KEPT)).toContainText('6 kartu');
    await expect(deckBox(page, new RegExp(`^${KEPT}`))).toBeChecked();
    await reloadStored(page);
    await expect(ownRows(page)).toHaveCount(1);
    await expect(ownRow(page, KEPT)).toContainText('6 kartu');
  });

  test('a ticked round that cannot be copied is not overwritten', async ({ page }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    await refuseDeckSaves(page, 'main ', 1); // the copy
    await writeSecondRound(page);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await playNone(page);
    // The new cards are in a deck that nothing overwrites, so the recap offers nothing to keep.
    await expect(page.getByText(NOTE, { exact: true })).toHaveCount(0);
    await expect(button(page, 'simpen jadi deck')).toHaveCount(0);
    await reloadStored(page);
    await expect(ownRows(page)).toHaveCount(2);
    await expect(ownRows(page).filter({ hasText: '6 kartu' })).toContainText(WRITTEN);
    await expect(ownRows(page).filter({ hasText: '6 kartu' }).getByRole('button')).toHaveText('simpen');
    await expect(ownRows(page).filter({ hasText: '9 kartu' }).getByRole('button')).toHaveText('ubah');
    await expect(ownRows(page).filter({ hasText: '9 kartu' })).toContainText(KEPT);
    await expect(ownRow(page, WRITTEN)).toHaveCount(1);
  });

  test('batal while the ticked round is still being copied loses nothing', async ({ page, context }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    const release = await holdStore(context, 'decks');
    await writeSecondRound(page);
    await expect(heading(page)).toHaveText('semua udah nulis');
    await button(page, 'batal').click();
    await release();
    await goOn(page, 'balik');
    await expect.poll(() => storedDeckSizes(page)).toEqual([6, 6]);
    await page.reload();
    await expect(ownRow(page, WRITTEN)).toContainText('6 kartu');
    await expect(ownRow(page, KEPT)).toContainText('6 kartu');
  });

  test('a round played before the ticked one is copied is stored, whatever is called off after it', async ({ page, context }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    const release = await holdStore(context, 'decks');
    await writeSecondRound(page);
    await playNone(page);
    await goOn(page, 'isi kartu baru');
    await button(page, 'batal').click();
    await release();
    await expect.poll(() => storedDeckSizes(page)).toEqual([6, 9]);
    await goOn(page, 'balik');
    await expect(ownRow(page, WRITTEN)).toContainText('9 kartu');
    await expect(ownRow(page, KEPT)).toContainText('6 kartu');
  });

  test('simpen jadi deck keeps the round just played, also before that is stored', async ({ page, context }) => {
    await playFirstRound(page);
    await settle(page);
    await deckBox(page, /^permainan terakhir/).check();
    const release = await holdStore(context, 'decks');
    await writeSecondRound(page);
    await playNone(page);
    await button(page, 'simpen jadi deck').click();
    await release();
    await expect(page.getByText(`kesimpen jadi deck "${KEPT} (2)".`, { exact: true })).toBeFocused();
    await goOn(page, 'balik');
    await expect(ownRows(page)).toHaveCount(2);
    await expect(ownRow(page, `${KEPT} (2)`)).toContainText('9 kartu');
  });

  test('without writing there are no new cards to write', async ({ page }) => {
    await startNamedSession(page, ['Ani', 'Budi']);
    await button(page, 'udahan').click();
    await expect(button(page, 'main lagi')).toBeVisible();
    await expect(button(page, 'isi kartu baru')).toHaveCount(0);
  });

  test('the recap fits a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await writeCards(page, 'Budi', BUDI);
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await playToRecap(page);
    for (const name of ['main lagi', 'yang belom ketebak aja', 'isi kartu baru', 'balik']) {
      const box = await boxOf(button(page, name));
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // Two rows, so that the bar leaves room for the cards.
    const middle = async (name: string) => (await centreOf(button(page, name)))[1];
    expect(await middle('isi kartu baru')).toBeCloseTo(await middle('main lagi'), 0);
    expect(await middle('balik')).toBeCloseTo(await middle('yang belom ketebak aja'), 0);
    expect(await middle('balik')).toBeGreaterThan(await middle('main lagi'));
  });

  test('the choice is remembered', async ({ page }) => {
    await page.goto('/jidatan/');
    await openSettings(page);
    await namedSwitch(page).check();
    await button(page, 'lanjut').click();
    await expect(page.getByRole('group', { name: 'kartu rahasia per orang' })).toHaveAccessibleDescription(
      /^tiap orang nulis kartu/,
    );
    await expect(cardsChoice(page, '3 kartu')).toBeChecked();
    await cardsChoice(page, '5 kartu').check();
    await expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject({ cardsEach: 5 });
    await reloadToPlayers(page);
    await expect(cardsChoice(page, '5 kartu')).toBeChecked();
  });

  test('writing needs two players and no deck', async ({ page }) => {
    await openSetup(page);
    await openSettings(page);
    await namedSwitch(page).check();
    await goOn(page, 'lanjut');
    await addPlayers(page, ['Ani']);
    await expect(status(page)).toHaveText('minimal 2 pemain');
    await expect(button(page, 'lanjut')).toBeDisabled();
    await addPlayers(page, ['Budi']);
    await expect(status(page)).toHaveText('2 pemain');
    // A name left in the field is added on the way, or keeps the screen open.
    await playerField(page).fill('ani');
    await goOn(page, 'lanjut');
    await expect(page.getByRole('alert')).toHaveText('nama itu udah ada.');
    await playerField(page).fill('Citra');
    await goOn(page, 'lanjut');
    await expect(heading(page)).toHaveText('oper HP ke Ani');
    await expect.poll(() => stored(page, 'jidatan.players')).toEqual(NAMES);
  });

  test('cards that cannot be saved still play', async ({ page }) => {
    await page.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'decks') throw new DOMException('no room', 'QuotaExceededError');
        return put.apply(this, args);
      };
    });
    await openEntry(page);
    await writeCards(page, 'Ani', ANI);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await writeCards(page, 'Budi', BUDI);
    await expect(page.getByRole('alert')).toHaveText('gagal nyimpen di perangkat ini. coba tutup tab lain, atau cek ruang penyimpanan lu.');
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await tapReady(page);
    expect(BUDI).toContain(await passCountdown(page));
    await button(page, 'udahan').click();
    await expect(page.getByRole('alert')).toHaveText('perubahan terakhir gagal kesimpen di perangkat ini.');
  });
});
