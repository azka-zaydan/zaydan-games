import { type Page, expect } from '@playwright/test';
import { button, cardCount, deckBox, makeDeck, newCard, openNewDeck, test } from './play-support';

const summary = (page: Page) => page.locator('summary');
const ownRows = (page: Page) => page.getByRole('list', { name: 'deck lu', exact: true }).getByRole('listitem');

const databases = (page: Page) => page.evaluate(() => indexedDB.databases());

// What a player had before there were own decks: version 1 of the database, with one store.
const STORED = {
  'jidatan.settings': {
    secondsPerCard: 30,
    jeda: true,
    jawaban: false,
    named: false,
    sensitivity: 'normal',
    tiltMeans: 'nunduk-benar',
    fullscreen: true,
    sound: true,
    vibrate: true,
  },
  'jidatan.decks': ['preset:jajan-mulu'],
};

// Makes that database before the page asks for it. Held, it stays open and deaf to the request for a newer version.
async function startFromVersion1(page: Page, { held }: { held: boolean }) {
  await page.addInitScript(
    ({ entries, keepOpen }) => {
      // Only on the first load: a reload finds what the page has made of it.
      if (sessionStorage.getItem('version 1 made')) return;
      sessionStorage.setItem('version 1 made', 'yes');
      const opening = indexedDB.open('zaydan-games', 1);
      opening.onupgradeneeded = () => {
        const kv = opening.result.createObjectStore('kv');
        for (const [key, value] of Object.entries(entries)) kv.put(value, key);
      };
      opening.onsuccess = () => {
        if (keepOpen) Reflect.set(window, 'held', opening.result);
        else opening.result.close();
      };
    },
    { entries: STORED, keepOpen: held },
  );
}

test('what was stored before own decks is kept, and a deck can be added', async ({ page }) => {
  await startFromVersion1(page, { held: false });
  await page.goto('/jidatan/');
  await expect(summary(page)).toContainText('30 detik');
  await expect(deckBox(page, /^Jajan Mulu/)).toBeChecked();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await databases(page)).toEqual([{ name: 'zaydan-games', version: 2 }]);

  await makeDeck(page, ['satu', 'dua']);
  await page.reload();
  await expect(ownRows(page)).toHaveCount(1);
  await expect(ownRows(page)).toContainText('2 kartu');
  await expect(summary(page)).toContainText('30 detik');
  await expect(deckBox(page, /^Jajan Mulu/)).toBeChecked();
});

test('an old database that stays open elsewhere holds up nothing', async ({ page }) => {
  await startFromVersion1(page, { held: true });
  await page.goto('/jidatan/');
  await expect(summary(page)).toContainText('60 detik · tilt normal', { timeout: 2000 });
  await expect(page.getByRole('checkbox', { checked: true, name: /kartu/ })).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, 'held').version)).toBe(1);

  await openNewDeck(page);
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('gagal nyimpen. cek ruang penyimpanan lu.');
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'selesai').click();
  await expect(ownRows(page)).toContainText('1 kartu');
});
