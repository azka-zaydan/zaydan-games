import { type BrowserContext, type Page, expect } from '@playwright/test';
import { OWN_PREFIX } from '../../src/core/deck/edit';
import { LAST_ROUND_ID } from '../../src/core/deck/round';
import type { Deck } from '../../src/core/deck/types';
import { DB_NAME, STORES } from '../../src/data/db';
import { PRESETS } from '../../src/presets';
import {
  FRAMES,
  SETTLE,
  allowDeckSaves,
  boxOf,
  button,
  cardCount,
  centreOf,
  deckBox,
  expectPhase,
  goOn,
  holdStore,
  makeDeck,
  newCard,
  openNewDeck,
  openSettings,
  openSetup,
  passCountdown,
  pasteText,
  refuseDeckSaves,
  reloadStored,
  removeCard,
  settle,
  slowDeckSaves,
  stage,
  stored,
  tapReady,
  test,
} from './play-support';

const TODAY = 'deck 1 Jan 2026'; // the name a new deck gets, by the clock of `openSetup`
const NO_OWN_DECK = 'belom ada. bikin sendiri, isinya terserah lu.';
const FAILED = 'gagal nyimpen di perangkat ini. coba tutup tab lain, atau cek ruang penyimpanan lu.';

const ownRows = (page: Page) => page.getByRole('list', { name: 'deck lu', exact: true }).getByRole('listitem');
const nameField = (page: Page) => page.getByRole('textbox', { name: 'nama deck', exact: true });
const cardField = (page: Page) => page.getByRole('textbox', { name: 'isi kartu', exact: true });
const pickedStatus = (page: Page) => page.getByRole('status').filter({ hasText: 'deck' });

function jajanMulu() {
  const deck = PRESETS.find((preset) => preset.name === 'Jajan Mulu');
  if (!deck) throw new Error('no such deck');
  return deck;
}

// Puts a deck straight into storage; the page must have opened its database already, and reads it on a reload.
async function seedDeck(page: Page, deck: Deck) {
  await page.evaluate(
    ({ name, store, deck }) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const writing = opening.result.transaction(store, 'readwrite');
          writing.objectStore(store).put(deck);
          writing.onerror = () => reject(writing.error);
          writing.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    { name: DB_NAME, store: STORES.decks, deck },
  );
}

// The page as it starts, with its own decks and picks read from storage.
async function reload(page: Page) {
  await reloadStored(page);
  await expect(button(page, 'bikin deck')).toBeVisible();
}

test('a new deck is made, saved and played', async ({ page }) => {
  const cards = ['nasi uduk', 'pak rt', 'odong-odong'];
  await openSetup(page);
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
  await makeDeck(page, cards);
  await expect(newCard(page)).toBeFocused();
  await button(page, 'selesai').click();

  await expect(page.getByRole('heading', { level: 1, name: 'Jidatan' })).toBeFocused();
  await expect(page.getByText(NO_OWN_DECK)).toHaveCount(0);
  await expect(ownRows(page)).toHaveCount(1);
  await expect(ownRows(page)).toContainText(TODAY);
  await expect(ownRows(page)).toContainText('3 kartu');
  await expect(deckBox(page, TODAY)).toBeChecked();
  await expect.poll(() => stored(page, 'jidatan.decks')).toHaveLength(1);

  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
  expect(cards).toContain(await passCountdown(page));

  await reload(page);
  await expect(ownRows(page)).toHaveCount(1);
  await expect(deckBox(page, TODAY)).toBeChecked();
  await expect(pickedStatus(page)).toHaveText('1 deck · 3 kartu');
});

test('a deck with nothing to deal counts as none', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['nasi uduk']);
  await button(page, 'selesai').click();
  await expect.poll(() => stored(page, 'jidatan.decks')).toHaveLength(1);
  const picks = await stored(page, 'jidatan.decks');
  await seedDeck(page, {
    id: String(Array.isArray(picks) ? picks[0] : ''),
    name: 'kosong',
    style: 'jelasin',
    createdAt: 1,
    updatedAt: 1,
    cards: [{ id: '1', text: '\u202e' }],
  });
  await reload(page);
  await expect(deckBox(page, 'kosong')).toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: 'pilih deck dulu' })).toBeVisible();
  await expect(button(page, 'mulai')).toBeDisabled();
});

test('a deck with nothing to deal says so when it is shared, by link and by file', async ({ page }) => {
  const NOTHING = 'deck ini belom punya kartu yang bisa dikirim. isi dulu teks kartunya.';
  const cards = ['\u202e', '\u2066'].map((text, i) => ({ id: `${i}`, text }));
  await openSetup(page);
  await seedDeck(page, { id: `${OWN_PREFIX}kosong`, name: 'kosong', style: 'jelasin', createdAt: 1, updatedAt: 1, cards });
  await reload(page);
  await button(page, 'ubah kosong').click();
  await button(page, 'bagiin').click();
  await expect(page.getByRole('group', { name: 'lewat link', exact: true }).getByRole('alert')).toHaveText(NOTHING);
  await button(page, 'siapin file').click();
  await expect(page.getByRole('group', { name: 'lewat file', exact: true }).getByRole('alert')).toHaveText(NOTHING);
});

test('cards stay closed', async ({ page }) => {
  const secret = /rahasia satu/;
  await openSetup(page);
  await makeDeck(page, ['rahasia satu']);
  await expect(page.getByText('kartunya ketutup, biar gak keliatan pas HP dioper.')).toBeVisible();
  // The markup holds every name, description and attribute as well.
  expect(await page.content()).not.toMatch(secret);

  await button(page, 'selesai').click();
  await expect(deckBox(page, TODAY)).toHaveAccessibleName(`${TODAY} 1 kartu jelasin`);
  await expect(deckBox(page, TODAY)).toHaveAccessibleDescription('');
  expect(await page.content()).not.toMatch(secret);

  await button(page, `ubah ${TODAY}`).click();
  expect(await page.content()).not.toMatch(secret);
  await button(page, 'intip').click();
  await expect(page.getByText(secret)).toBeVisible();

  await goOn(page, 'balik');
  await button(page, `ubah ${TODAY}`).click();
  await expect(button(page, 'intip')).toBeVisible();
  await expect(page.getByText(secret)).toHaveCount(0);
});

test('a card can be changed and removed', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu', 'dua']);
  await button(page, 'intip').click();
  const rows = page.getByRole('listitem');
  await expect(rows).toHaveText([/^dua/, /^satu/]);

  await button(page, 'ubah kartu satu').click();
  await expect(cardField(page)).toBeFocused();
  await cardField(page).fill('tiga');
  await cardField(page).press('Enter');
  await expect(rows).toHaveText([/^dua/, /^tiga/]);
  await expect(button(page, 'ubah kartu tiga')).toBeFocused();

  await button(page, 'ubah kartu tiga').click();
  await cardField(page).fill('empat');
  await cardField(page).press('Escape');
  await expect(rows).toHaveText([/^dua/, /^tiga/]);

  await button(page, 'ubah kartu tiga').click();
  await cardField(page).fill('DUA');
  await button(page, 'simpen').click();
  await expect(rows.getByRole('alert')).toHaveText('kartu itu udah ada.');
  await button(page, 'batal').click();
  await expect(rows).toHaveText([/^dua/, /^tiga/]);

  await removeCard(page, 'dua');
  await expect(button(page, 'ubah kartu tiga')).toBeFocused();
  await expect(rows).toHaveText([/^tiga/]);
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'tutup daftar kartu').click();
  await expect(rows).toHaveCount(0);
});

test('removing a card keeps the focus nearby', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu', 'dua', 'tiga']);
  await button(page, 'intip').click();
  await button(page, 'ubah kartu dua').click();
  await cardField(page).fill('dua lagi');
  await removeCard(page, 'tiga');
  await expect(cardField(page)).toBeFocused();
  await expect(cardField(page)).toHaveValue('dua lagi');
  await button(page, 'batal').click();
  await removeCard(page, 'satu');
  await expect(button(page, 'ubah kartu dua')).toBeFocused();
  await removeCard(page, 'dua');
  await expect(newCard(page)).toBeFocused();
});

test('a card is removed only after a question in its row', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu', 'dua', 'tiga']);
  await button(page, 'intip').click();
  const rows = page.getByRole('listitem');
  const question = page.getByRole('group', { name: 'hapus kartu ini?', exact: true });

  await button(page, 'hapus kartu dua').click();
  await expect(rows.nth(1).getByRole('group', { name: 'hapus kartu ini?', exact: true })).toBeVisible();
  await expect(question.getByRole('button')).toHaveText(['hapus', 'gak jadi']);
  await expect(button(page, 'gak jadi')).toBeFocused();
  await expect(button(page, 'ubah kartu dua')).toHaveCount(0);
  await expect(rows).toHaveCount(3);

  // Neither answer listens to the second tap of a double tap.
  await button(page, 'gak jadi').click();
  await button(page, 'hapus').click();
  await page.clock.runFor(SETTLE - 1);
  await button(page, 'gak jadi').click();
  await button(page, 'hapus').click();
  await expect(question).toBeVisible();
  await expect(rows).toHaveCount(3);
  await page.clock.runFor(1);
  await button(page, 'gak jadi').click();
  await expect(question).toHaveCount(0);
  await expect(button(page, 'hapus kartu dua')).toBeFocused();
  await expect(rows).toHaveCount(3);

  // There is one question at a time, and none after the cards were closed.
  await button(page, 'hapus kartu dua').click();
  await button(page, 'hapus kartu satu').click();
  await expect(question).toHaveCount(1);
  await expect(button(page, 'hapus kartu dua')).toBeVisible();
  await button(page, 'tutup daftar kartu').click();
  await expect(question).toHaveCount(0);
  await button(page, 'intip').click();
  await expect(question).toHaveCount(0);
  await expect(rows).toHaveText([/^tiga/, /^dua/, /^satu/]);
});

test('a double tap on hapus removes one card at most', async ({ page }) => {
  // Room for every row, so that the page does not scroll between two taps on one place.
  await page.setViewportSize({ width: 390, height: 1400 });
  await openSetup(page);
  await makeDeck(page, ['satu', 'dua', 'tiga', 'empat']);
  await button(page, 'intip').click();
  const rows = page.getByRole('listitem');
  const ask = await centreOf(button(page, 'hapus kartu tiga'));
  await page.mouse.click(...ask);
  await page.mouse.click(...ask);
  await expect(page.getByText('hapus kartu ini?', { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(4);

  await settle(page);
  const yes = await centreOf(button(page, 'hapus'));
  await page.mouse.click(...yes);
  await page.mouse.click(...yes);
  await expect(rows).toHaveText([/^empat/, /^dua/, /^satu/]);
  await expect(cardCount(page, 3)).toBeVisible();
});

test('hapus deck is only there for a deck that is kept', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await expect(button(page, 'selesai')).toBeVisible();
  await expect(button(page, 'hapus deck')).toHaveCount(0);
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await expect(button(page, 'hapus deck')).toBeVisible();

  // Without cards it is still stored.
  await button(page, 'intip').click();
  await removeCard(page, 'satu');
  await expect(cardCount(page, 0)).toBeVisible();
  await expect(button(page, 'hapus deck')).toBeVisible();
  await button(page, 'selesai').click();
  await button(page, `ubah ${TODAY}`).click();
  await expect(button(page, 'hapus deck')).toBeVisible();
});

test('a refused card says why', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['Nasi Uduk']);
  const alert = page.getByRole('alert');
  const refusals = [
    ['', 'kartunya masih kosong.'],
    ['x'.repeat(61), 'kepanjangan. paling banyak 60 huruf.'],
    ['nasi UDUK', 'kartu itu udah ada.'],
  ] as const;
  for (const [text, reason] of refusals) {
    await newCard(page).fill(text);
    await newCard(page).press('Enter');
    await expect(alert).toHaveText(reason);
    await expect(newCard(page)).toHaveValue(text);
    await expect(cardCount(page, 1)).toBeVisible();
    await newCard(page).pressSequentially('a');
    await expect(alert).toHaveCount(0);
  }
});

test('a full deck takes no more cards', async ({ page }) => {
  const cards = Array.from({ length: 300 }, (_, i) => ({ id: `c${i}`, text: `kartu ke-${i}` }));
  const full: Deck = { id: 'deck:penuh', name: 'penuh', style: 'jelasin', createdAt: 1, updatedAt: 1, cards };
  await openSetup(page);
  await seedDeck(page, full);
  await reload(page);
  await button(page, 'ubah penuh').click();
  await newCard(page).fill('satu lagi');
  await newCard(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('deck ini udah penuh, isinya 300 kartu.');
  await expect(cardCount(page, 300)).toBeVisible();
});

test('the last round can be kept from its row', async ({ page }) => {
  const made = new Date('2026-01-01T10:00:00').getTime();
  const cards = [
    { id: 'a', text: 'rahasia satu', author: 'Ani' },
    { id: 'b', text: 'rahasia dua', author: 'Budi' },
  ];
  const kept = 'main 1 Jan 2026';
  await openSetup(page);
  await seedDeck(page, {
    id: LAST_ROUND_ID,
    name: 'permainan terakhir',
    style: 'jelasin',
    createdAt: made,
    updatedAt: made,
    cards,
  });
  await reload(page);
  const last = deckBox(page, /^permainan terakhir/);
  await expect(last).toHaveAccessibleDescription('ketimpa kalo ada yang nulis kartu lagi.');
  await expect(button(page, 'ubah permainan terakhir')).toHaveCount(0);
  await last.check();

  const keep = button(page, 'simpen permainan terakhir jadi deck');
  await expect(keep).toHaveText('simpen');
  const box = await boxOf(keep);
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await keep.click();

  await expect(button(page, `ubah ${kept}`)).toBeFocused();
  await expect(ownRows(page)).toHaveCount(1);
  await expect(ownRows(page)).toContainText('2 kartu');
  await expect(deckBox(page, new RegExp(`^${kept}`))).toBeChecked();
  await expect(deckBox(page, new RegExp(`^${kept}`))).toHaveAccessibleDescription('');
  expect(await page.content()).not.toMatch(/rahasia (satu|dua)/);

  await reload(page);
  await expect(ownRows(page)).toHaveCount(1);
  await expect(ownRows(page)).toContainText(kept);
  await expect(ownRows(page)).toContainText('2 kartu');
  await expect(deckBox(page, new RegExp(`^${kept}`))).toBeChecked();
});

// A round of two cards from an earlier visit, on the setup.
async function openWithLastRound(page: Page) {
  const made = new Date('2026-01-01T10:00:00').getTime();
  await openSetup(page);
  await seedDeck(page, {
    id: LAST_ROUND_ID,
    name: 'permainan terakhir',
    style: 'jelasin',
    createdAt: made,
    updatedAt: made,
    cards: [
      { id: 'a', text: 'rahasia satu', author: 'Ani' },
      { id: 'b', text: 'rahasia dua', author: 'Budi' },
    ],
  });
  await reload(page);
}

test('a keep from the row that cannot be saved leaves the row', async ({ page }) => {
  await openWithLastRound(page);
  await deckBox(page, /^permainan terakhir/).check();
  await refuseDeckSaves(page);
  const keep = button(page, 'simpen permainan terakhir jadi deck');
  await keep.click();
  await expect(page.getByRole('alert')).toHaveText('perubahan terakhir gagal kesimpen di perangkat ini.');
  await page.clock.runFor(FRAMES);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(ownRows(page)).toHaveCount(1);
  await expect(keep).toHaveText('simpen');
  await expect(deckBox(page, /^permainan terakhir/)).toBeChecked();

  // The next try starts clean.
  await allowDeckSaves(page);
  await keep.click();
  await expect(button(page, 'ubah main 1 Jan 2026')).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await reload(page);
  await expect(ownRows(page)).toHaveCount(1);
  await expect(deckBox(page, /^main 1 Jan 2026/)).toBeChecked();
});

test('a double tap on simpen does not open the editor', async ({ page }) => {
  await openWithLastRound(page);
  const place = await centreOf(button(page, 'simpen permainan terakhir jadi deck'));
  await page.mouse.click(...place);
  const edit = button(page, 'ubah main 1 Jan 2026');
  await expect(edit).toBeFocused();
  // The second tap lands on what is there now.
  const box = await boxOf(edit);
  expect(place[0]).toBeGreaterThan(box.x);
  expect(place[0]).toBeLessThan(box.x + box.width);
  expect(place[1]).toBeGreaterThan(box.y);
  expect(place[1]).toBeLessThan(box.y + box.height);
  await page.mouse.click(...place);
  await page.clock.runFor(SETTLE - 1);
  await page.mouse.click(...place);
  await expect(edit).toBeVisible();
  await expect(nameField(page)).toHaveCount(0);

  await page.clock.runFor(1);
  await page.mouse.click(...place);
  await expect(nameField(page)).toHaveValue('main 1 Jan 2026');
});

test('leaving adds the card that is still being typed', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('satu');
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText('1 kartu');
  await expect(deckBox(page, TODAY)).toBeChecked();

  await button(page, `ubah ${TODAY}`).click();
  await newCard(page).fill('dua');
  await goOn(page, 'balik');
  await expect(ownRows(page)).toContainText('2 kartu');

  await button(page, `ubah ${TODAY}`).click();
  await newCard(page).fill('DUA');
  await goOn(page, 'selesai');
  await expect(page.getByRole('alert')).toHaveText('kartu itu udah ada.');
  await expect(newCard(page)).toBeFocused();
  await expect(newCard(page)).toHaveValue('DUA');
  await newCard(page).fill('  ');
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText('2 kartu');
});

test('a paste with line breaks is one card', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).focus();
  await pasteText(page, 'nasi\nuduk');
  await button(page, 'tambah').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await expect(newCard(page)).toBeFocused();
  await button(page, 'intip').click();
  await expect(page.getByRole('listitem')).toHaveText([/^nasi uduk/]);
});

test('the name can be changed', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await nameField(page).fill('anak kantor');
  await nameField(page).press('Enter');
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText('anak kantor');
  await reload(page);
  await expect(ownRows(page)).toContainText('anak kantor');

  await button(page, 'ubah anak kantor').click();
  await nameField(page).fill('');
  await nameField(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('nama deck gak boleh kosong.');
  await expect(nameField(page)).toHaveValue('anak kantor');
  // The reason is still there, but the name in the field is a good one again.
  await expect(nameField(page)).toHaveAttribute('aria-invalid', 'false');
});

test('a name of emoji can be typed to its full length and no further', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await nameField(page).fill('');
  await nameField(page).pressSequentially('\u{1F600}'.repeat(41));
  await expect(nameField(page)).toHaveValue('\u{1F600}'.repeat(40));
  // One of them in the place of a letter needs more room than the letter had.
  await nameField(page).fill('x'.repeat(40));
  await nameField(page).press('Shift+ArrowLeft');
  await nameField(page).pressSequentially('\u{1F600}\u{1F600}');
  await expect(nameField(page)).toHaveValue(`${'x'.repeat(39)}\u{1F600}`);
  await nameField(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: `${'x'.repeat(39)}\u{1F600}`, exact: true })).toBeAttached();
});

test('a long name that is dropped or put in at once is not cut', async ({ page }) => {
  const long = 'y'.repeat(45);
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await nameField(page).fill('');
  // As from the clipboard strip of a keyboard.
  await nameField(page).focus();
  await page.keyboard.insertText(long);
  await expect(nameField(page)).toHaveValue(long);
  await nameField(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('namanya kepanjangan. paling banyak 40 huruf.');

  await nameField(page).fill('');
  await newCard(page).fill(long);
  await newCard(page).selectText();
  const from = await boxOf(newCard(page));
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(...(await centreOf(nameField(page))), { steps: 5 });
  await page.mouse.up();
  // Leaving the empty field for the other one has put the old name back.
  await expect(nameField(page)).toHaveValue(`${TODAY}${long}`);
});

test('a word that a keyboard composes ends at the longest name, and takes nothing off a longer one', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  const keyboard = await page.context().newCDPSession(page);
  const compose = async (word: string) => {
    await nameField(page).press('End');
    for (let n = 1; n <= word.length; n++) {
      await keyboard.send('Input.imeSetComposition', { text: word.slice(0, n), selectionStart: n, selectionEnd: n });
    }
    await nameField(page).blur();
  };
  await nameField(page).fill('x'.repeat(38));
  await compose('abc');
  await expect(nameField(page)).toHaveValue(`${'x'.repeat(38)}ab`);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await nameField(page).fill('y'.repeat(45));
  await compose('abc');
  await expect(nameField(page)).toHaveValue(`${'y'.repeat(45)}abc`);
  await expect(page.getByRole('alert')).toHaveText('namanya kepanjangan. paling banyak 40 huruf.');
});

test('the editor cuts no word on the narrowest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openSetup(page);
  await openNewDeck(page);
  // How much wider a text is than the room its field has for it.
  const excess = (field: Element) => {
    const text = field instanceof HTMLInputElement ? field.placeholder : (field as HTMLSelectElement).selectedOptions[0].text;
    const style = getComputedStyle(field);
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('no canvas');
    context.font = style.font;
    const room = field.getBoundingClientRect().width - 2 * parseFloat(style.borderLeftWidth);
    return context.measureText(text).width - (room - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
  };
  expect(await newCard(page).evaluate(excess)).toBeLessThanOrEqual(0);
  const [longest] = PRESETS.map(({ name }) => name).sort((a, b) => b.length - a.length);
  const choice = page.getByRole('combobox', { name: 'pilih deck', exact: true });
  await choice.selectOption(longest);
  expect(await choice.evaluate(excess)).toBeLessThanOrEqual(0);

  const [gallery, search] = await Promise.all(['foto dari galeri', 'cari foto'].map((name) => boxOf(button(page, name))));
  expect(gallery.height).toBe(search.height);
});

test('a name that is too long cannot be typed, and a pasted one stays to be shortened', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const alert = page.getByRole('alert');
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await expect(nameField(page)).toHaveAttribute('aria-invalid', 'false');
  const line = () => nameField(page).evaluate((field) => getComputedStyle(field).borderTopWidth);
  expect(await line()).toBe('1px');
  await nameField(page).fill('');
  await nameField(page).pressSequentially('x'.repeat(41));
  await expect(nameField(page)).toHaveValue('x'.repeat(40));
  await expect(alert).toHaveCount(0);

  const long = 'y'.repeat(45);
  await nameField(page).selectText();
  await pasteText(page, long);
  await expect(nameField(page)).toHaveValue(long);
  // With Enter first, which must not be stopped by the browser's own check of the field.
  for (const leave of [() => nameField(page).press('Enter'), () => nameField(page).blur()]) {
    await leave();
    await expect(alert).toHaveText('namanya kepanjangan. paling banyak 40 huruf.');
    await expect(nameField(page)).toHaveValue(long);
    await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(nameField(page)).toHaveAccessibleDescription('namanya kepanjangan. paling banyak 40 huruf.');
    expect(await line()).toBe('2px');
  }
  const [field, reason] = [await boxOf(nameField(page)), await boxOf(alert)];
  expect(reason.y).toBeGreaterThanOrEqual(field.y + field.height);

  // The limit is back for what is typed next, and the shortened name is taken.
  await nameField(page).press('End');
  await nameField(page).pressSequentially('z');
  await expect(nameField(page)).toHaveValue(long);
  for (let n = 0; n < 5; n++) await nameField(page).press('Backspace');
  await expect(alert).toHaveCount(0);
  await nameField(page).press('Enter');
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'y'.repeat(40), exact: true })).toBeAttached();
});

test('a refused name keeps the editor open', async ({ page }) => {
  const alert = page.getByRole('alert');
  await openSetup(page);
  await makeDeck(page, ['satu']);
  const refusals = [
    ['selesai', '', 'nama deck gak boleh kosong.'],
    ['balik', 'x'.repeat(41), 'namanya kepanjangan. paling banyak 40 huruf.'],
  ] as const;
  for (const [leave, name, reason] of refusals) {
    await nameField(page).fill(name);
    // The second time as well: the name in the field is still not one.
    for (let n = 0; n < 2; n++) {
      await button(page, leave).click();
      await expect(alert).toHaveText(reason);
      await expect(nameField(page)).toBeFocused();
      await expect(nameField(page)).toHaveValue(name);
    }
  }
  await nameField(page).fill('arisan');
  await expect(alert).toHaveCount(0);
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText('arisan');
});

test('a name that was put back does not keep the editor open', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await nameField(page).fill('');
  await newCard(page).focus();
  await expect(page.getByRole('alert')).toHaveText('nama deck gak boleh kosong.');
  await expect(nameField(page)).toHaveValue(TODAY);
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText(TODAY);
});

test('a double tap on selesai does not start a session', async ({ page }) => {
  // On a wide screen the two buttons are apart.
  await page.setViewportSize({ width: 390, height: 844 });
  await openSetup(page);
  await makeDeck(page, ['satu']);
  const place = await centreOf(button(page, 'selesai'));
  await page.mouse.click(...place);
  await expect(deckBox(page, TODAY)).toBeChecked();
  // The second tap lands on what is there now.
  const box = await boxOf(button(page, 'mulai'));
  expect(place[0]).toBeGreaterThan(box.x);
  expect(place[0]).toBeLessThan(box.x + box.width);
  expect(place[1]).toBeGreaterThan(box.y);
  expect(place[1]).toBeLessThan(box.y + box.height);
  await page.mouse.click(...place);
  await page.clock.runFor(SETTLE - 1);
  await page.mouse.click(...place);
  await expect(button(page, 'mulai')).toBeVisible();
  await expect(stage(page)).toHaveCount(0);

  await page.clock.runFor(1);
  await page.mouse.click(...place);
  await expectPhase(page, 'siap');
});

test('a double tap on balik in the editor does not go past the setup', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  const place = await centreOf(button(page, 'balik'));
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

test('a deck is only said to be kept when no save of it is under way', async ({ page }) => {
  const saved = page.getByText('kesimpen di perangkat ini', { exact: true });
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await slowDeckSaves(page); // by the clock of the page, which stands still
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    Reflect.set(window, 'puts', 0);
    IDBObjectStore.prototype.put = function (...args) {
      Reflect.set(window, 'puts', Reflect.get(window, 'puts') + 1);
      return put.apply(this, args);
    };
  });
  const puts = () => page.evaluate((): unknown => Reflect.get(window, 'puts'));
  for (const text of ['dua', 'tiga']) {
    await newCard(page).fill(text);
    await newCard(page).press('Enter');
  }
  await expect(cardCount(page, 3)).toBeVisible();
  await expect.poll(puts).toBe(1);
  await expect(saved).toHaveCount(0);

  // The second save starts when the first one is done.
  await page.clock.runFor(1500);
  await expect.poll(puts).toBe(2);
  await expect(saved).toHaveCount(0);

  await page.clock.runFor(1500);
  await expect(saved).toBeVisible();
  await reload(page);
  await expect(ownRows(page)).toContainText('3 kartu');
});

test('a reload waits for the saves that are still in line', async ({ page, context }) => {
  await openSetup(page);
  await openNewDeck(page);
  const release = await holdStore(context, STORES.decks);
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await newCard(page).fill('dua');
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText('2 kartu');
  await expect(deckBox(page, TODAY)).toBeChecked();

  // Both are on the screen, and neither is stored.
  let left = false;
  page.once('framenavigated', () => (left = true));
  const reloading = reload(page);
  await page.waitForTimeout(300);
  expect(left).toBe(false);
  await release();
  await reloading;
  await expect(ownRows(page)).toContainText('2 kartu');
  await expect(deckBox(page, TODAY)).toBeChecked();
});

test('a name and style chosen before the first card are kept with it', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await nameField(page).fill('arisan');
  await page.getByRole('radio', { name: 'peragain', exact: true }).check();
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
  await reload(page);
  await expect(deckBox(page, 'arisan')).toHaveAccessibleName('arisan 1 kartu peragain');
});

test('a deck that never had a card leaves nothing behind', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await nameField(page).fill('kosong');
  await button(page, 'balik').click();
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
  await expect(ownRows(page)).toHaveCount(0);
  await reload(page);
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
  await expect(ownRows(page)).toHaveCount(0);
});

test('salin fills a new deck from a built-in one', async ({ page }) => {
  const source = jajanMulu();
  await openSetup(page);
  await openNewDeck(page);
  const choice = page.getByRole('combobox', { name: 'pilih deck', exact: true });
  await expect(choice.getByRole('option')).toHaveText(PRESETS.map((preset) => preset.name));
  await choice.selectOption('Jajan Mulu');
  await button(page, 'salin kartunya').click();
  await expect(cardCount(page, source.cards.length)).toBeVisible();
  await expect(button(page, 'intip')).toBeFocused();
  await expect(page.getByRole('listitem')).toHaveCount(0);
  await expect(page.getByText('atau mulai dari deck bawaan')).toHaveCount(0);
  await expect(button(page, 'salin kartunya')).toHaveCount(0);
});

test('a deck can be deleted', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await expect(deckBox(page, TODAY)).toBeChecked();
  await button(page, `ubah ${TODAY}`).click();

  await button(page, 'hapus deck').click();
  await expect(page.getByText('yakin? deck ini ilang beneran.')).toBeVisible();
  await button(page, 'gak jadi').click();
  await expect(cardCount(page, 1)).toBeVisible();

  await button(page, 'hapus deck').click();
  await button(page, 'hapus').click();
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
  await expect(page.getByText('pilih deck dulu')).toBeVisible();
  await expect.poll(() => stored(page, 'jidatan.decks')).toEqual([]);
  await reload(page);
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
});

test('an emptied deck cannot be picked', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await expect(deckBox(page, TODAY)).toBeChecked();
  await button(page, `ubah ${TODAY}`).click();
  await button(page, 'intip').click();
  await removeCard(page, 'satu');
  await expect(cardCount(page, 0)).toBeVisible();
  await goOn(page, 'balik');
  await expect(deckBox(page, TODAY)).toBeDisabled();
  await expect(deckBox(page, TODAY)).not.toBeChecked();
  await expect(button(page, 'mulai')).toBeDisabled();
});

test('own decks mix with built-in ones', async ({ page }) => {
  await openSetup(page);
  await makeDeck(page, ['satu', 'dua']);
  await button(page, 'selesai').click();
  await settle(page);
  await deckBox(page, /^Jajan Mulu/).check();
  await expect(pickedStatus(page)).toHaveText(`2 deck · ${2 + jajanMulu().cards.length} kartu`);
});

// A setup whose decks take longer than it waits for them, with an own deck, a built-in one and a setting stored.
async function openWithLateDecks(page: Page, context: BrowserContext): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const read: unknown[] = [];
    Reflect.set(window, 'read', read);
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key);
      request.addEventListener('success', () => read.push(key));
      return request;
    };
  });
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await settle(page);
  await deckBox(page, /^Jajan Mulu/).check();
  await openSettings(page);
  await page.getByRole('radio', { name: '30 detik', exact: true }).check();
  await expect.poll(() => stored(page, 'jidatan.decks')).toHaveLength(2);
  await expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject({ secondsPerCard: 30 });

  const release = await holdStore(context, STORES.decks);
  await page.reload();
  // The clock stands still, so the wait only ends once the rest has been read.
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, 'read')))
    .toEqual(expect.arrayContaining(['jidatan.settings', 'jidatan.decks']));
  await expect(page.getByText('bentar, lagi dimuat.')).toBeVisible();
  await page.clock.runFor(1000);
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
  return release;
}

test('decks that load late hold up nothing else', async ({ page, context }) => {
  const release = await openWithLateDecks(page, context);
  await expect(page.locator('summary')).toContainText('30 detik');
  await expect(deckBox(page, /^Jajan Mulu/)).toBeChecked();
  await expect(pickedStatus(page)).toHaveText(`1 deck · ${jajanMulu().cards.length} kartu`);
  await release();
  await expect(ownRows(page)).toHaveCount(1);
  await expect(deckBox(page, TODAY)).toBeChecked();
  await expect(pickedStatus(page)).toHaveText(`2 deck · ${1 + jajanMulu().cards.length} kartu`);
});

test('decks that load late leave newer picks alone', async ({ page, context }) => {
  const release = await openWithLateDecks(page, context);
  await deckBox(page, /^Jalanan/).check();
  await release();
  await expect(ownRows(page)).toHaveCount(1);
  await expect(deckBox(page, TODAY)).not.toBeChecked();
  await expect(deckBox(page, /^Jajan Mulu/)).toBeChecked();
  await expect(deckBox(page, /^Jalanan/)).toBeChecked();
});

test('a delete that fails says so on the setup', async ({ page }) => {
  await page.addInitScript(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (this.name === 'decks') throw new DOMException('refused', 'UnknownError');
      return remove.call(this, key);
    };
  });
  await openSetup(page);
  await makeDeck(page, ['satu']);
  await button(page, 'selesai').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button(page, `ubah ${TODAY}`).click();
  await button(page, 'hapus deck').click();
  await button(page, 'hapus').click();
  await expect(page.getByText(NO_OWN_DECK)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('perubahan terakhir gagal kesimpen di perangkat ini.');
});

test('saving that fails says so', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'decks') throw new DOMException('no room', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await openSetup(page);
  await openNewDeck(page);
  await expect(page.getByText(FAILED)).toHaveCount(0);
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText(FAILED);
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'selesai').click();
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
  expect(await passCountdown(page)).toBe('satu');
});
