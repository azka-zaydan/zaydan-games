import { readFile, truncate, writeFile } from 'node:fs/promises';
import { type Browser, type Locator, type Page, type Route, expect } from '@playwright/test';
import sharp from 'sharp';
import commons from '../../src/core/media/fixtures/commons.json' with { type: 'json' };
import searchEn from '../../src/core/media/fixtures/search-en.json' with { type: 'json' };
import searchId from '../../src/core/media/fixtures/search-id.json' with { type: 'json' };
import type { Deck } from '../../src/core/deck/types';
import type { MediaRecord } from '../../src/core/media/types';
import { crc32 } from '../../src/core/share/crc32';
import { encodeFileDeck } from '../../src/core/share/deck-file';
import { findLinkData, linkFragment } from '../../src/core/share/link';
import type { SharedDeck } from '../../src/core/share/shared';
import { MANIFEST_NAME, photoName, zipHeaders } from '../../src/core/share/zip';
import { DB_NAME, STORES } from '../../src/data/db';
import { PRESETS } from '../../src/presets';
import klipyItems from './fixtures/klipy-items.json' with { type: 'json' };
import {
  SETTLE,
  addPhotoCard,
  addPlayers,
  allowDeckSaves,
  boxOf,
  button,
  cardCount,
  cardsChoice,
  deckBox,
  expectPhase,
  goOn,
  holdSensors,
  fragmentOf,
  holdStore,
  makeDeck,
  newCard,
  noise,
  openNewDeck,
  openPlayers,
  openSetup,
  refuseDeckSaves,
  removeCard,
  stored,
  test,
  settle,
} from './play-support';

const CARDS = ['cilok', 'kuda lumping'];

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36';

const heading = (page: Page) => page.getByRole('heading', { name: 'bagiin deck ini', exact: true });
const panel = (page: Page) => page.getByRole('group', { name: 'bagiin deck ini', exact: true });
// The two ways to hand a deck out, each with a status of its own.
const linkPart = (page: Page) => panel(page).getByRole('group', { name: 'lewat link', exact: true });
const filePart = (page: Page) => panel(page).getByRole('group', { name: 'lewat file', exact: true });
const linkField = (page: Page) => page.getByRole('textbox', { name: 'link deck', exact: true });

function everything<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    ({ name, store }) =>
      new Promise<T[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const reading = opening.result.transaction(store).objectStore(store).getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            opening.result.close();
            resolve(reading.result);
          };
        };
      }),
    { name: DB_NAME, store },
  );
}
const decksOf = (page: Page) => everything<Deck>(page, STORES.decks);
const picturesOf = (page: Page) => everything<MediaRecord>(page, STORES.media);

/** The bytes of the only picture in storage. */
const storedPicture = (page: Page) =>
  page.evaluate(
    ({ name, store }) =>
      new Promise<number[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const reading = opening.result.transaction(store).objectStore(store).getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            opening.result.close();
            resolve([...new Uint8Array(reading.result[0].bytes)]);
          };
        };
      }),
    { name: DB_NAME, store: STORES.media },
  );

/** For each call that a browser allows only during a tap: whether it still counted the tap. A stub writes it down. */
const tapsCounted = (page: Page) => page.evaluate((): unknown => Reflect.get(window, 'tapsCounted'));

/** Taps from within the page and counts what was called before the tap was over: anything that waits first is missed. */
const calledDuringTap = (page: Page, name: string) =>
  button(page, name).evaluate((node) => {
    const calls: unknown[] = Reflect.get(window, 'tapsCounted');
    const before = calls.length;
    if (node instanceof HTMLElement) node.click();
    return calls.length - before;
  });

async function openPanel(page: Page, cards: readonly string[] = CARDS) {
  await openSetup(page);
  await makeDeck(page, cards);
  await button(page, 'bagiin').click();
  await expect(heading(page)).toBeFocused();
  await expect(button(page, 'salin link')).toBeVisible();
}

function expectLink(page: Page, link: string) {
  expect(link.startsWith(`${new URL('/jidatan/', page.url()).href}#d=`)).toBe(true);
  expect(link.endsWith('0')).toBe(true);
  expect(findLinkData(link).ok).toBe(true);
}

test('copies a link that holds the deck', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPanel(page);
  await expect(button(page, 'bagiin')).toHaveCount(0);
  await expect(button(page, 'kirim link')).toHaveCount(0); // this browser has no sheet to share with
  await button(page, 'salin link').click();
  await expect(linkPart(page).getByRole('status')).toHaveText('link kesalin');
  expectLink(page, await page.evaluate(() => navigator.clipboard.readText()));
});

test.describe('with a sheet to share with', () => {
  const SEND_FAILED = 'gagal ngirim dari sini. pake "salin link" aja.';

  // The sheet stays open until the test answers for it. What is shared and what is copied is written down.
  async function stubShare(page: Page) {
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      const copies: string[] = [];
      const tapsCounted: boolean[] = [];
      Object.assign(window, { shared, copies, tapsCounted });
      navigator.clipboard.writeText = async (text) => void copies.push(text);
      Reflect.set(navigator, 'share', (data: unknown) => {
        shared.push(data);
        tapsCounted.push(navigator.userActivation.isActive);
        return new Promise<void>((resolve, reject) => {
          const answer = (error: string | null) => (error === null ? resolve() : reject(new DOMException('refused', error)));
          Reflect.set(window, 'answerSheet', answer);
        });
      });
    });
  }

  /** Closes the sheet that was opened last, with the name of an error or without one. Resolves once the page has dealt with it. */
  const answerSheet = (page: Page, error: string | null) =>
    page.evaluate(async (name) => {
      Reflect.get(window, 'answerSheet')(name);
      // A message comes after everything the answer set off. No timer: the clock of the page stands still.
      await new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = resolve;
        port2.postMessage(null);
      });
    }, error);

  const listOf = (page: Page, name: 'shared' | 'copies') =>
    page.evaluate((key): unknown[] => Reflect.get(window, key), name);

  async function expectSilence(page: Page) {
    expect((await panel(page).getByRole('status').allTextContents()).join('')).toMatch(/^\s*$/);
    expect(await panel(page).getByRole('alert').count()).toBe(0);
    expect(await listOf(page, 'copies')).toEqual([]);
  }

  test('sends the link and nothing else', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, null);
    const shared = await listOf(page, 'shared');
    const url = String(Reflect.get(Object(shared[0]), 'url'));
    expect(shared).toEqual([{ url }]);
    expectLink(page, url);
    expect(await tapsCounted(page)).toEqual([true]);
    await expectSilence(page);
    expect(await calledDuringTap(page, 'kirim link')).toBe(1);
  });

  test('says nothing when the sheet is closed', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, 'AbortError');
    await expectSilence(page);
  });

  test('says when the sheet does not work, and copies nothing by itself', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, 'NotAllowedError');
    await expect(panel(page).getByRole('alert')).toHaveText(SEND_FAILED);
    expect(await listOf(page, 'copies')).toEqual([]);
    await expect(button(page, 'kirim link')).toBeFocused();

    // The line goes once the link got out in the other way.
    await button(page, 'salin link').click();
    await expect(linkPart(page).getByRole('status')).toHaveText('link kesalin');
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
    expect(await listOf(page, 'copies')).toHaveLength(1);
  });

  test('says it again when the sheet fails again', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await answerSheet(page, 'NotAllowedError');
    const first = await panel(page).getByRole('alert').elementHandle();
    await button(page, 'kirim link').click();
    await answerSheet(page, 'NotAllowedError');
    await expect(panel(page).getByRole('alert')).toHaveText(SEND_FAILED);
    // Only a line that is new in the page is announced.
    expect(await first?.evaluate((node) => node.isConnected)).toBe(false);
  });

  test('sends again while the first sheet never came to an end', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await button(page, 'kirim link').click();
    expect(await listOf(page, 'shared')).toHaveLength(2);
    await answerSheet(page, null);
    await expectSilence(page);
  });

  test('a sheet that fails after the panel was closed changes nothing', async ({ page }) => {
    await stubShare(page);
    await openPanel(page);
    await button(page, 'kirim link').click();
    await button(page, 'tutup bagiin').click();
    await expect(heading(page)).toHaveCount(0);
    await answerSheet(page, 'NotAllowedError');
    expect(await listOf(page, 'copies')).toEqual([]);
    await expect(page.getByText(SEND_FAILED)).toHaveCount(0);
    await expect(button(page, 'bagiin')).toBeFocused();
  });

  // Some browsers do not focus a tapped button: the field loses the focus to nothing, or keeps it.
  for (const [what, blurs] of [
    ['loses the focus to nothing', true],
    ['keeps the focus', false],
  ] as const) {
    test(`saves a new name on a tap in the panel when its field ${what}`, async ({ page }) => {
      await stubShare(page);
      await openPanel(page);
      const name = page.getByRole('textbox', { name: 'nama deck', exact: true });
      for (const [turn, target] of ['salin link', 'kirim link'].entries()) {
        await name.fill(`jajan ${turn}`);
        await button(page, target).evaluate(async (node, leaves) => {
          node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          if (leaves && document.activeElement instanceof HTMLElement) document.activeElement.blur();
          await Promise.resolve(); // the page is drawn again before the click of a real tap
          if (node instanceof HTMLElement) node.click();
        }, blurs);
        await expect(heading(page)).toHaveCount(0);
        await expect(button(page, 'bagiin')).toBeFocused();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(`jajan ${turn}`);
        await button(page, 'bagiin').click();
        await expect(button(page, 'salin link')).toBeVisible();
      }
      expect(await listOf(page, 'copies')).toEqual([]);
      expect(await listOf(page, 'shared')).toEqual([]);
    });
  }
});

test('shows the link to copy by hand when the browser refuses to', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
  });
  await openPanel(page);
  await expect(linkField(page)).toHaveCount(0);
  await button(page, 'salin link').click();
  await expect(panel(page).getByRole('alert')).toHaveText('gak bisa nyalin otomatis. salin sendiri dari kotak ini.');
  await expect(linkField(page)).toBeFocused();
  await expect(linkField(page)).toHaveAttribute('readonly');
  const link = await linkField(page).inputValue();
  expectLink(page, link);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(link);
});

test('keeps the link to copy by hand when sending it fails after that', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
    Reflect.set(navigator, 'share', () => Promise.reject(new DOMException('refused', 'NotAllowedError')));
  });
  await openPanel(page);
  await button(page, 'salin link').click();
  await expect(linkField(page)).toBeFocused();
  await button(page, 'kirim link').click();
  await expect(panel(page).getByText('gagal ngirim dari sini. pake "salin link" aja.', { exact: true })).toBeVisible();
  await expect(linkField(page)).toBeVisible();
  await expect(panel(page).getByText('gak bisa nyalin otomatis. salin sendiri dari kotak ini.', { exact: true })).toBeVisible();

  // It goes once copying works.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.resolve();
  });
  await button(page, 'salin link').click();
  await expect(linkPart(page).getByRole('status')).toHaveText('link kesalin');
  await expect(linkField(page)).toHaveCount(0);
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
});

/** Call before the page is opened. The browser refuses to copy, but only once the returned function is called. */
async function refuseCopyLater(page: Page) {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () =>
      new Promise((_, reject) => {
        Reflect.set(window, 'refuseCopy', () => reject(new DOMException('refused', 'NotAllowedError')));
      });
  });
  return () => page.evaluate(() => Reflect.get(window, 'refuseCopy')());
}

test('a refusal to copy that comes late leaves the focus where the player went', async ({ page }) => {
  const refuse = await refuseCopyLater(page);
  await openPanel(page);
  await button(page, 'salin link').click();
  await button(page, 'siapin file').focus();
  await refuse();
  await expect(linkField(page)).toBeVisible();
  await expect(button(page, 'siapin file')).toBeFocused();
});

test('says how many cards stay behind because another one has their text, by link and by file', async ({ page }) => {
  const merged = (part: Locator) => part.getByText('1 kartu dobel gak ikut: teksnya sama kayak kartu lain.', { exact: true });
  await openPanel(page);
  await button(page, 'siapin file').click();
  await expect(filePart(page).getByRole('status')).toHaveText(/^filenya siap/);
  await expect(panel(page)).not.toContainText('dobel');

  // Two players can write the same card in secret, and the round can be kept as a deck.
  await expect.poll(async () => (await decksOf(page))[0]?.cards.length).toBe(2);
  await page.evaluate(
    ({ name, store }) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const change = opening.result.transaction(store, 'readwrite');
          const reading = change.objectStore(store).getAll();
          reading.onsuccess = () => {
            const [deck] = reading.result;
            deck.cards.push({ id: 'twin', text: 'Cilok', author: 'Budi' });
            change.objectStore(store).put(deck);
          };
          change.onerror = () => reject(change.error);
          change.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    { name: DB_NAME, store: STORES.decks },
  );
  await page.reload();
  await button(page, 'ubah deck 1 Jan 2026').click();
  await expect(cardCount(page, 3)).toBeVisible();
  await button(page, 'bagiin').click();
  await expect(merged(linkPart(page))).toBeVisible();
  await expect(merged(filePart(page))).toHaveCount(0);
  await button(page, 'siapin file').click();
  await expect(merged(filePart(page))).toBeVisible();
  await expect(panel(page)).not.toContainText(/cilok/i);
});

test('says how many photos stay behind', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await addPhotoCard(page, 'kucing');
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'bagiin').click();
  await expect(
    panel(page).getByText('1 kartu fotonya gak ikut di link. kalo mau fotonya ikut, kirim sebagai file.', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).locator('img')).toHaveCount(0);
});

test('warns about a long link', async ({ page }) => {
  await openPanel(page, noise(40, 50));
  await expect(panel(page).getByText(/^linknya panjang \(\d{4} karakter\)\./)).toBeVisible();
});

test('says so when the browser cannot make a link', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'CompressionStream'));
  await openSetup(page);
  await makeDeck(page, CARDS);
  await button(page, 'bagiin').click();
  await expect(panel(page).getByRole('alert')).toHaveText('gagal bikin link di browser ini. kirim sebagai file aja.');
  await expect(panel(page).getByRole('button')).toHaveText(['siapin file', 'tutup']);
});

test('is not offered for a deck without cards', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await expect(button(page, 'salin kartunya')).toBeVisible();
  await expect(button(page, 'bagiin')).toHaveCount(0);
});

test('closes when the deck changes', async ({ page }) => {
  await openPanel(page);
  await newCard(page).fill('cireng');
  await expect(heading(page)).toBeVisible();
  await newCard(page).press('Enter');
  await expect(cardCount(page, 3)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await expect(newCard(page)).toBeFocused();

  await button(page, 'bagiin').click();
  await page.getByRole('radio', { name: 'peragain', exact: true }).check();
  await expect(heading(page)).toHaveCount(0);

  await button(page, 'intip').click();
  await button(page, 'bagiin').click();
  await removeCard(page, 'cireng');
  await expect(cardCount(page, 2)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
});

test('closes when a new name is left for a button in it, and keeps the focus', async ({ page }) => {
  await openPanel(page);
  const name = page.getByRole('textbox', { name: 'nama deck', exact: true });
  await name.fill('jajan');
  await button(page, 'salin link').click({ noWaitAfter: true });
  await expect(heading(page)).toHaveCount(0);
  await expect(button(page, 'bagiin')).toBeFocused();

  // A field outside the panel gets the focus as usual.
  await button(page, 'bagiin').click();
  await name.fill('jajanan');
  await newCard(page).click();
  await expect(heading(page)).toHaveCount(0);
  await expect(newCard(page)).toBeFocused();
});

test('closes with its own button, which gives the focus back', async ({ page }) => {
  await openPanel(page);
  await button(page, 'tutup bagiin').click();
  await expect(heading(page)).toHaveCount(0);
  await expect(button(page, 'bagiin')).toBeFocused();
});

test('its button and the one of the cards do not share a name', async ({ page }) => {
  await openPanel(page);
  await button(page, 'intip').click();
  const closing = page.getByRole('button').filter({ hasText: /^\s*tutup\s*$/ });
  await expect(closing).toHaveCount(2);
  await expect(closing.nth(0)).toHaveAccessibleName('tutup daftar kartu');
  await expect(closing.nth(1)).toHaveAccessibleName('tutup bagiin');
});

test('shows none of the cards', async ({ page }) => {
  await openPanel(page);
  await expect(panel(page)).toContainText('lewat link');
  for (const text of CARDS) await expect(panel(page)).not.toContainText(text);
});

test.describe('as a file', () => {
  const READY = /^filenya siap: jidatan-deck-1-jan-2026\.zip, \d+ KB\.\s*$/;
  const FILE_SEND_FAILED =
    'gagal ngirim file dari sini. coba sekali lagi; kalo tetep gagal, kirim lewat link (foto dari galeri gak ikut).';
  const status = (page: Page) => filePart(page).getByRole('status');

  /** The panel of a deck with a photo from the gallery and a card without a picture. */
  async function openWithPhoto(page: Page) {
    await openSetup(page);
    await openNewDeck(page);
    await addPhotoCard(page, 'kucing');
    await newCard(page).fill('cilok');
    await newCard(page).press('Enter');
    await expect(cardCount(page, 2)).toBeVisible();
    await expect.poll(async () => (await decksOf(page))[0]?.cards.length).toBe(2);
    await button(page, 'bagiin').click();
    await expect(heading(page)).toBeFocused();
  }

  /** Writes down what is shared, and answers with the name of an error or without one. */
  async function stubFileShare(page: Page, error: string | null = null) {
    await page.addInitScript((name) => {
      const shared: unknown[] = [];
      const tapsCounted: boolean[] = [];
      Object.assign(window, { shared, tapsCounted });
      Reflect.set(navigator, 'share', async (data: ShareData) => {
        const files = (data.files ?? []).map((file) => ({ name: file.name, type: file.type, size: file.size }));
        shared.push({ keys: Object.keys(data), files });
        tapsCounted.push(navigator.userActivation.isActive);
        if (name !== null) throw new DOMException('refused', name);
      });
    }, error);
  }
  const sharedFiles = (page: Page) => page.evaluate((): unknown => Reflect.get(window, 'shared'));

  test('downloads the deck with its photo', async ({ page }) => {
    await page.addInitScript(() => {
      const tapsCounted: boolean[] = [];
      Object.assign(window, { tapsCounted });
      const { click } = HTMLAnchorElement.prototype;
      HTMLAnchorElement.prototype.click = function () {
        tapsCounted.push(navigator.userActivation.isActive);
        click.call(this);
      };
    });
    await openWithPhoto(page);
    await expect(filePart(page)).toContainText('semuanya ikut, termasuk foto dari galeri.');
    await expect(filePart(page).getByRole('button')).toHaveText(['siapin file']);
    await button(page, 'siapin file').click();
    await expect(status(page)).toHaveText(READY);
    await expect(filePart(page).getByRole('heading')).toBeFocused(); // the button that was tapped is gone
    await expect(filePart(page).getByRole('button')).toHaveText(['unduh file']);
    await expect(panel(page).locator('img')).toHaveCount(0);

    const downloading = page.waitForEvent('download');
    await goOn(page, 'unduh file');
    const download = await downloading;
    expect(await tapsCounted(page)).toEqual([true]);
    expect(download.suggestedFilename()).toBe('jidatan-deck-1-jan-2026.zip');
    await expect(status(page)).toHaveText('filenya ada di folder unduhan. dari WhatsApp, kirim sebagai dokumen.');
    await expect(button(page, 'unduh file')).toBeFocused();

    const file = await readFile(await download.path());
    expect(file.subarray(0, 4)).toEqual(Buffer.from('PK\x03\x04', 'latin1'));
    const end = file.subarray(-22);
    expect(end.subarray(0, 4)).toEqual(Buffer.from('PK\x05\x06', 'latin1'));
    expect(end.readUInt16LE(10)).toBe(2); // the deck and its photo
    expect(file.includes(Buffer.from(await storedPicture(page)))).toBe(true);
    expect(await calledDuringTap(page, 'unduh file')).toBe(1);
  });

  test('leaves out a photo that is gone from storage, and says so', async ({ page }) => {
    await openWithPhoto(page);
    await page.evaluate(
      ({ name, store }) =>
        new Promise<void>((resolve, reject) => {
          const opening = indexedDB.open(name);
          opening.onerror = () => reject(opening.error);
          opening.onsuccess = () => {
            const clearing = opening.result.transaction(store, 'readwrite');
            clearing.objectStore(store).clear();
            clearing.onerror = () => reject(clearing.error);
            clearing.oncomplete = () => {
              opening.result.close();
              resolve();
            };
          };
        }),
      { name: DB_NAME, store: STORES.media },
    );
    await button(page, 'siapin file').click();
    await expect(status(page).getByText('1 foto gak bisa ikut. kartunya tetep ikut, tanpa foto.', { exact: true })).toBeVisible();
    await expect(status(page).getByText(READY)).toBeVisible();
    await expect(button(page, 'unduh file')).toBeVisible();
  });

  test('tells how far it is, and reads no further once the panel is closed', async ({ page, context }) => {
    await openSetup(page);
    await openNewDeck(page);
    for (const text of ['kucing', 'anjing']) await addPhotoCard(page, text);
    await expect.poll(async () => (await decksOf(page))[0]?.cards.length).toBe(2);
    // Which pictures are asked for from now on, and how many of them came.
    await page.evaluate((store) => {
      const reads = { asked: 0, came: 0 };
      Object.assign(window, { reads });
      const { get } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.get = function (key) {
        const request = get.call(this, key);
        if (this.name === store) {
          reads.asked += 1;
          request.addEventListener('success', () => (reads.came += 1));
        }
        return request;
      };
    }, STORES.media);
    const reads = () => page.evaluate((): unknown => Reflect.get(window, 'reads'));
    const release = await holdStore(context, STORES.media);
    await button(page, 'bagiin').click();
    await button(page, 'siapin file').click();
    await expect(status(page)).toHaveText('nyiapin file, foto 0 dari 2');
    await expect(filePart(page).getByRole('button')).toHaveCount(0);
    await expect.poll(reads).toEqual({ asked: 1, came: 0 });
    await button(page, 'tutup bagiin').click();
    await expect(button(page, 'bagiin')).toBeFocused();
    await button(page, 'bagiin').click();
    await release();
    await expect.poll(reads).toMatchObject({ came: 1 });
    await picturesOf(page); // comes after a read that would have followed the first one
    expect(await reads()).toEqual({ asked: 1, came: 1 });
    await expect(filePart(page).getByRole('button')).toHaveText(['siapin file']);
    await expect(status(page)).toHaveText('');
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
  });

  test('a double tap on siapin file does not hand the file out', async ({ page }) => {
    const downloads: string[] = [];
    page.on('download', (download) => downloads.push(download.suggestedFilename()));
    await openPanel(page);
    await button(page, 'siapin file').scrollIntoViewIfNeeded();
    const { y, height } = await boxOf(button(page, 'siapin file'));
    const top = (await boxOf(filePart(page))).y;
    await button(page, 'siapin file').click();
    await expect(status(page)).toHaveText(READY);
    // The buttons are below where the tapped one was, and deaf at first.
    const now = await boxOf(button(page, 'unduh file'));
    expect(now.y - (await boxOf(filePart(page))).y).toBeGreaterThanOrEqual(y + height - top);
    await button(page, 'unduh file').click();
    await page.clock.runFor(SETTLE - 1);
    await button(page, 'unduh file').click();
    await expect(status(page)).toHaveText(READY);
    expect(downloads).toEqual([]);
    await page.clock.runFor(1);
    const downloading = page.waitForEvent('download');
    await button(page, 'unduh file').click();
    await downloading;
    expect(downloads).toHaveLength(1);
  });

  test('says when a file cannot be made, and makes it after all when asked again', async ({ page }) => {
    await page.addInitScript(() => {
      const { File } = window;
      Reflect.set(window, 'File', function (...args: ConstructorParameters<typeof File>) {
        if (Reflect.get(window, 'roomy')) return new File(...args);
        throw new RangeError('no memory');
      });
    });
    await openPanel(page);
    await button(page, 'siapin file').click();
    await expect(filePart(page).getByRole('alert')).toHaveText(
      'gagal bikin file. coba sekali lagi; kalo tetep gagal, kirim lewat link (foto dari galeri gak ikut).',
    );
    await expect(filePart(page).getByRole('button')).toHaveText(['siapin file']);
    await expect(filePart(page).getByRole('heading')).toBeFocused();
    await expect(status(page)).toHaveText('');

    await page.evaluate(() => Reflect.set(window, 'roomy', true));
    await button(page, 'siapin file').click();
    await expect(status(page)).toHaveText(READY);
    await expect(filePart(page).getByRole('alert')).toHaveCount(0);
    await expect(filePart(page).getByRole('button')).toHaveText(['unduh file']);
  });

  test.describe('on an iPhone', () => {
    test.use({ userAgent: IPHONE });

    test('sends the file and nothing else', async ({ page }) => {
      await stubFileShare(page);
      await openWithPhoto(page);
      await button(page, 'siapin file').click();
      await expect(filePart(page).getByRole('button')).toHaveText(['kirim file', 'unduh file']);
      await goOn(page, 'kirim file');
      const file = { name: 'jidatan-deck-1-jan-2026.zip', type: 'application/zip', size: expect.any(Number) };
      await expect.poll(() => sharedFiles(page)).toEqual([{ keys: ['files'], files: [file] }]);
      expect(await tapsCounted(page)).toEqual([true]);
      expect(await calledDuringTap(page, 'kirim file')).toBe(1);
      await expect(panel(page).getByRole('alert')).toHaveCount(0);
      await expect(status(page)).toHaveText(READY);
    });

    test('only sends in the installed app', async ({ page }) => {
      await stubFileShare(page);
      await page.addInitScript(() => Reflect.set(navigator, 'standalone', true));
      await openPanel(page);
      await button(page, 'siapin file').click();
      await expect(filePart(page).getByRole('button')).toHaveText(['kirim file']);
    });

    test('says when the sheet does not work, and the buttons stay', async ({ page }) => {
      await stubFileShare(page, 'NotAllowedError');
      await openPanel(page);
      await button(page, 'siapin file').click();
      await goOn(page, 'kirim file');
      const failed = filePart(page).getByRole('alert');
      await expect(failed).toHaveText(FILE_SEND_FAILED);
      await expect(filePart(page).getByRole('button')).toHaveText(['kirim file', 'unduh file']);
      await expect(button(page, 'kirim file')).toBeFocused();

      // A second failure puts a new line in the page, since only that is announced.
      const first = await failed.elementHandle();
      await goOn(page, 'kirim file');
      await expect.poll(() => sharedFiles(page)).toHaveLength(2);
      await expect.poll(() => first?.evaluate((node) => node.isConnected)).toBe(false);
      await expect(failed).toHaveText(FILE_SEND_FAILED);

      // The line goes once the file got out in the other way.
      const downloading = page.waitForEvent('download');
      await goOn(page, 'unduh file');
      await downloading;
      await expect(filePart(page).getByRole('alert')).toHaveCount(0);
    });

    test('says nothing when the sheet is closed', async ({ page }) => {
      await stubFileShare(page, 'AbortError');
      await openPanel(page);
      await button(page, 'siapin file').click();
      await goOn(page, 'kirim file');
      await expect.poll(() => sharedFiles(page)).toHaveLength(1);
      await expect(status(page)).toHaveText(READY);
      await expect(panel(page).getByRole('alert')).toHaveCount(0);
    });
  });

  test.describe('on Android', () => {
    test.use({ userAgent: ANDROID });

    test('only downloads, also with a sheet to share with', async ({ page }) => {
      await stubFileShare(page);
      await openPanel(page);
      await button(page, 'siapin file').click();
      await expect(filePart(page).getByRole('button')).toHaveText(['unduh file']);
    });
  });
});

test.describe('taking a deck in', () => {
  const NAME = 'jajan pasar';
  const BROKEN = 'linknya rusak atau kepotong. minta dikirim ulang, atau minta filenya.';
  const NEWER = 'link ini dari versi game yang lebih baru. gamenya lagi ngambil versi itu, tunggu bentar.';
  const NO_NEWER =
    'link ini dari versi game yang lebih baru, tapi versi itu belom nyampe ke sini. tutup semua tab game ini, terus buka lagi linknya.';
  const OFFLINE =
    'lagi gak ada sambungan. foto Wikipedia di deck ini cuma bisa diunduh pas online, jadi belom disimpen. nyalain internet dulu, terus simpen lagi.';
  const NO_LINK = 'gak nemu link deck di situ. salin lagi linknya dari chat, terus tempel di sini.';
  const NOT_SAVED =
    'gagal nyimpen di perangkat ini. gak ada yang disimpen. coba tutup tab lain, atau cek ruang penyimpanan lu.';
  const PLAIN: SharedDeck = { name: NAME, style: 'peragain', cards: CARDS.map((text) => ({ text })) };
  const FILES = ['Rendang Padang.jpg', 'Tidak ada.jpg']; // the second one is answered as missing
  const PICTURED: SharedDeck = {
    ...PLAIN,
    cards: FILES.map((file, i) => ({ text: CARDS[i] ?? '', media: { kind: 'wiki', file } })),
  };

  const ask = (page: Page) => page.getByRole('heading', { level: 1, name: 'masukin deck', exact: true });
  const preview = (page: Page) => page.getByRole('heading', { level: 1, name: 'deck kiriman', exact: true });
  const setup = (page: Page) => page.getByRole('heading', { level: 1, name: 'Jidatan', exact: true });
  const box = (page: Page) => page.getByRole('textbox', { name: 'tempel link deck', exact: true });
  const line = (page: Page, text: string) => page.getByText(text, { exact: true });

  /** The link another player copies from the editor. */
  async function linkFromEditor(browser: Browser): Promise<string> {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const sender = await context.newPage();
    await openPanel(sender);
    await button(sender, 'salin link').click();
    await expect(linkPart(sender).getByRole('status')).toHaveText('link kesalin');
    const link = await sender.evaluate(() => navigator.clipboard.readText());
    await context.close();
    return link;
  }

  // As `openSetup`, on an address with a deck in it.
  async function openLink(page: Page, link: string) {
    await page.clock.install({ time: new Date('2026-01-01T10:00:00') });
    await page.goto(link.startsWith('#') ? `/jidatan/${link}` : link);
    await expect(preview(page)).toBeFocused();
    await page.clock.pauseAt(new Date('2026-01-01T11:00:00'));
  }

  const setHash = (page: Page, fragment: string) =>
    page.evaluate((hash) => {
      location.hash = hash;
    }, fragment);

  async function paste(page: Page, text: string) {
    await button(page, 'masukin deck').click();
    await expect(ask(page)).toBeFocused();
    await box(page).fill(text);
    await button(page, 'buka').click();
  }

  async function expectNothingStored(page: Page) {
    await expect.poll(() => picturesOf(page)).toEqual([]);
    await expect.poll(() => decksOf(page)).toEqual([]);
  }

  async function expectNoCards(page: Page) {
    for (const text of CARDS) await expect(page.locator('body')).not.toContainText(text);
    await expect(page.locator('img')).toHaveCount(0);
  }

  const withCors = (contentType: string) => ({ 'access-control-allow-origin': '*', 'content-type': contentType });

  test('a name that turns the direction of the text leaves the sentence around it alone', async ({ page }) => {
    const name = `\u202e${NAME}`;
    await openLink(page, await fragmentOf({ name, style: 'jelasin', cards: [{ text: 'cilok' }] }));
    await button(page, 'simpen deck ini').click();
    const sentence = line(page, `kesimpen sebagai "${name}".`);
    await expect(sentence).toBeVisible();
    // The full stop is the last thing on the line.
    const [stop, end] = await sentence.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const { right } = range.getBoundingClientRect();
      const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let last: Node = node;
      while (texts.nextNode()) if (texts.currentNode.textContent) last = texts.currentNode;
      const length = last.textContent?.length ?? 0;
      range.setStart(last, length - 1);
      range.setEnd(last, length);
      return [range.getBoundingClientRect().right, right];
    });
    expect(stop).toBeCloseTo(end, 0);
  });

  /** Answers for Commons and its images. `asked` gets every address, `download` answers for a picture. */
  async function answerWiki(page: Page, download?: (route: Route, image: Buffer) => Promise<void>): Promise<URL[]> {
    const asked: URL[] = [];
    const image = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#a52' } }).jpeg().toBuffer();
    await page.context().route(
      (url) => /(^|\.)(wikimedia|wikipedia)\.org$/.test(url.hostname),
      (route) => {
        const url = new URL(route.request().url());
        asked.push(url);
        const found = { 'id.wikipedia.org': searchId, 'en.wikipedia.org': searchEn }[url.hostname];
        if (found) return route.fulfill({ headers: withCors('application/json'), body: JSON.stringify(found) });
        if (url.hostname === 'commons.wikimedia.org') {
          return route.fulfill({ headers: withCors('application/json'), body: JSON.stringify(commons) });
        }
        if (download) return download(route, image);
        return route.fulfill({ headers: withCors('image/jpeg'), body: image });
      },
    );
    return asked;
  }

  /** What becomes of the latest picture that is written to storage: 'asked', then 'stored'. */
  async function watchPictureWrites(page: Page) {
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.name === 'media') {
          Reflect.set(window, 'picture', 'asked');
          request.addEventListener('success', () => Reflect.set(window, 'picture', 'stored'));
        }
        return request;
      };
    });
    return () => page.evaluate((): unknown => Reflect.get(window, 'picture'));
  }

  test('a link that is opened shows what it holds but no card, and is saved when asked to', async ({ page, browser }) => {
    const link = await linkFromEditor(browser);
    await openLink(page, link);
    expect(page.url()).toBe(new URL('/jidatan/', link).href);
    await expect(line(page, 'deck 1 Jan 2026')).toBeVisible();
    await expect(line(page, 'jelasin')).toBeVisible();
    await expect(line(page, '2 kartu')).toBeVisible();
    await expect(page.getByText(/ pake /)).toHaveCount(0);
    await expect(button(page, 'salin link')).toHaveCount(0);
    await expectNoCards(page);
    await expectNothingStored(page);

    await button(page, 'simpen deck ini').click();
    await expect(line(page, 'kesimpen sebagai "deck 1 Jan 2026".')).toBeVisible();
    await expect(page.getByText(/gak keambil/)).toHaveCount(0);
    await expect(button(page, 'balik ke deck')).toBeFocused();
    await expectNoCards(page);
    await goOn(page, 'balik ke deck');
    await expect(setup(page)).toBeFocused();
    await expect(deckBox(page, 'deck 1 Jan 2026')).toBeChecked();
    const [deck] = await decksOf(page);
    await expect.poll(() => stored(page, 'jidatan.decks')).toEqual([deck?.id]);

    await button(page, 'ubah deck 1 Jan 2026').click();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await button(page, 'intip').click();
    await expect(page.getByRole('listitem')).toHaveText([/^kuda lumping/, /^cilok/]);
  });

  test('a link can be pasted with the message around it', async ({ page, browser }) => {
    const link = await linkFromEditor(browser);
    await openSetup(page);
    await paste(page, `coba nih ${link}`);
    await expect(preview(page)).toBeFocused();
    await expect(line(page, 'deck 1 Jan 2026')).toBeVisible();
    await expect(line(page, '2 kartu')).toBeVisible();
    await expectNoCards(page);
    await button(page, 'gak jadi').click();

    // Words on the line after it do not become a part of it. Enter does what the button does.
    await box(page).fill(`${link}\nseru`);
    await box(page).press('Enter');
    await expect(preview(page)).toBeFocused();
  });

  test('says why a link does not work, and keeps what was typed', async ({ page }) => {
    const cut = (await fragmentOf(PLAIN)).replace(/.{10}0$/, '0');
    await openSetup(page);
    await paste(page, cut);
    await expect(page.getByRole('alert')).toHaveText(BROKEN);
    await expect(box(page)).toHaveValue(cut);
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(box(page)).toHaveAccessibleDescription(BROKEN);
    const [field, reason] = [await boxOf(box(page)), await boxOf(page.getByRole('alert'))];
    expect(reason.y).toBeGreaterThanOrEqual(field.y + field.height);
    expect(reason.y).toBeLessThan((await boxOf(button(page, 'pilih file deck'))).y);
    for (const [text, reason] of [
      ['halo', NO_LINK],
      ['#d=2abc0', NEWER],
      ['#d=hello', BROKEN],
      [
        linkFragment('A'.repeat(16_001)),
        'linknya kepanjangan, kayaknya bukan link deck. minta link yang bener, atau minta filenya.',
      ],
    ] as const) {
      await box(page).fill(text);
      await button(page, 'buka').click();
      await expect(page.getByRole('alert')).toHaveText(reason);
    }
    await expectNothingStored(page);
  });

  test('a cut link that is opened leads to the form', async ({ page }) => {
    await page.goto(`/jidatan/${(await fragmentOf(PLAIN)).slice(0, -10)}`);
    await expect(page.getByRole('alert')).toHaveText(BROKEN);
    await expect(ask(page)).toBeFocused();
    await expect(box(page)).toHaveValue('');
    expect(new URL(page.url()).hash).toBe('');
    await expectNothingStored(page);
  });

  test('a link of a later version stays in the address, for after the update', async ({ page }) => {
    await page.goto('/jidatan/#d=2abc0');
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    await expect(ask(page)).toBeFocused();
    expect(new URL(page.url()).hash).toBe('#d=2abc0');
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    await button(page, 'balik').click();
    await expect(setup(page)).toBeFocused();
    expect(new URL(page.url()).hash).toBe('#d=2abc0');
    await expectNothingStored(page);
  });

  test('a pasted link of a later version leaves the address with the player', async ({ page }) => {
    const hash = () => new URL(page.url()).hash;
    await openSetup(page);
    await paste(page, '#d=2abc0');
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    expect(hash()).toBe('#d=2abc0');
    await button(page, 'balik').click();
    await expect(setup(page)).toBeFocused();
    expect(hash()).toBe('');

    await paste(page, '#d=2abc0');
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    await box(page).fill(await fragmentOf(PLAIN));
    await button(page, 'buka').click();
    await expect(preview(page)).toBeFocused();
    expect(hash()).toBe('');
    await page.reload();
    await expect(setup(page)).toBeVisible();
  });

  test('says so when no newer version comes for a link', async ({ page }) => {
    await openSetup(page);
    await paste(page, '#d=2abc0');
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    await page.clock.runFor(9_000);
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    await page.clock.runFor(1_000);
    await expect(page.getByRole('alert')).toHaveText(NO_NEWER);

    // The line about one link does not come up over that about the next.
    await button(page, 'buka').click();
    await expect(page.getByRole('alert')).toHaveText(NEWER);
    await box(page).fill('halo');
    await button(page, 'buka').click();
    await page.clock.runFor(10_000);
    await expect(page.getByRole('alert')).toHaveText(NO_LINK);
  });

  test('what is no link at all is not taken for one of a later version', async ({ page }) => {
    await page.goto('/jidatan/#d=hello');
    await expect(page.getByRole('alert')).toHaveText(BROKEN);
    expect(new URL(page.url()).hash).toBe('');
  });

  test('says so when the browser cannot open links', async ({ page }) => {
    await page.addInitScript(() => Reflect.deleteProperty(window, 'DecompressionStream'));
    await openSetup(page);
    await paste(page, await fragmentOf(PLAIN));
    await expect(page.getByRole('alert')).toHaveText('browser ini belom bisa buka link deck. minta filenya aja.');
  });

  test('leaves the query and any other fragment of the address alone', async ({ page }) => {
    await page.goto(`/jidatan/?a=1${await fragmentOf(PLAIN)}`);
    await expect(preview(page)).toBeFocused();
    expect(page.url()).toMatch(/\/jidatan\/\?a=1$/);
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();
    await setHash(page, '#decks');
    await expect(setup(page)).toBeVisible();
    expect(page.url()).toMatch(/#decks$/);
  });

  test('a name that is taken gets a number', async ({ page }) => {
    const fragment = await fragmentOf(PLAIN);
    await openLink(page, fragment);
    await button(page, 'simpen deck ini').click();
    await goOn(page, 'balik ke deck');
    await setHash(page, fragment);
    await button(page, 'simpen deck ini').click();
    await expect(line(page, `kesimpen sebagai "${NAME} (2)".`)).toBeVisible();
    await goOn(page, 'balik ke deck');
    await expect(deckBox(page, NAME)).toHaveCount(2);
    await expect(deckBox(page, `${NAME} (2)`)).toBeChecked();
  });

  test('a name that is taken gets a number, also before the own decks are there', async ({ page, context }) => {
    const fragment = await fragmentOf(PLAIN);
    await openLink(page, fragment);
    await button(page, 'simpen deck ini').click();
    await goOn(page, 'balik ke deck');
    await expect(deckBox(page, NAME)).toBeChecked();

    const release = await holdStore(context, STORES.decks);
    const later = await context.newPage();
    await later.goto(`/jidatan/${fragment}`);
    await expect(line(later, 'bentar, lagi dimuat.')).toBeVisible();
    await later.clock.runFor(1000); // no screen waits for them for longer than this
    await expect(preview(later)).toBeFocused();
    await button(later, 'simpen deck ini').click();
    await release();
    await expect(line(later, `kesimpen sebagai "${NAME} (2)".`)).toBeVisible();
  });

  test('own decks that never load hold up no saving', async ({ page }) => {
    await page.addInitScript((store) => {
      const { getAll } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.getAll = function (...args) {
        const request = getAll.apply(this, args);
        if (this.name === store) request.addEventListener('success', (event) => event.stopImmediatePropagation());
        return request;
      };
    }, STORES.decks);
    await page.goto(`/jidatan/${await fragmentOf(PLAIN)}`);
    await button(page, 'simpen deck ini').click();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible({ timeout: 8000 });
    await expect(button(page, 'balik ke deck')).toBeFocused();
  });

  test('a database that an older page never lets go of ends in the line about saving', async ({ page }) => {
    await page.addInitScript((name) => {
      const opening = indexedDB.open(name, 1);
      opening.onsuccess = () => Reflect.set(window, 'held', opening.result); // deaf to the request for a newer version
    }, DB_NAME);
    await page.goto(`/jidatan/${await fragmentOf(PLAIN)}`);
    await button(page, 'simpen deck ini').click();
    await expect(page.getByRole('alert')).toHaveText(NOT_SAVED, { timeout: 8000 });
    await button(page, 'gak jadi').click();
    await expect(ask(page)).toBeFocused();
  });

  test('GIFs and built-in pictures come along', async ({ page }) => {
    const still = await readFile(new URL('./fixtures/still.jpg', import.meta.url));
    await page.route(/^https:\/\/api\.klipy\.com\//, (route) =>
      route.fulfill({ headers: withCors('application/json'), body: JSON.stringify(klipyItems) }),
    );
    await page.route(/^https:\/\/static\.klipy\.com\//, (route) =>
      route.fulfill({ headers: withCors('image/jpeg'), body: still }),
    );
    const preset = PRESETS.flatMap((deck) => deck.cards).find(({ media }) => media?.kind === 'preset')?.media;
    if (preset?.kind !== 'preset') throw new Error('no built-in picture');
    const gif = { kind: 'gif', provider: 'klipy', id: '3891409803962142' } as const;
    await openLink(
      page,
      await fragmentOf({ ...PLAIN, cards: [{ text: 'cilok', media: gif }, { text: 'kuda lumping', media: preset }] }),
    );
    await expect(line(page, '1 pake GIF')).toBeVisible();
    await expect(line(page, '1 pake foto')).toBeVisible();
    await expectNoCards(page);
    await button(page, 'simpen deck ini').click();
    await goOn(page, 'balik ke deck');
    expect((await decksOf(page))[0]?.cards.map(({ media }) => media)).toEqual([gif, preset]);

    await button(page, `ubah ${NAME}`).click();
    await button(page, 'intip').click();
    for (const text of CARDS) {
      const image = page.getByRole('listitem').filter({ hasText: text }).locator('img[alt=""]');
      await expect(image).toHaveCount(1);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0)))
        .toBeGreaterThan(0);
    }
  });

  test('photos from Wikipedia are downloaded on saving, and one that is gone is counted', async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const asked = await answerWiki(page, async (route, image) => {
      await held;
      await route.fulfill({ headers: withCors('image/jpeg'), body: image });
    });
    await openLink(page, await fragmentOf(PICTURED));
    await expect(line(page, '2 pake foto Wikipedia, diunduh pas disimpen')).toBeVisible();
    expect(asked).toEqual([]);

    await button(page, 'simpen deck ini').click();
    await expect(page.getByRole('status')).toHaveText('ngunduh foto 0 dari 2');
    await expect(preview(page)).toBeFocused();
    answer();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    await expect(line(page, '1 foto Wikipedia gak keambil. kartunya tetep ada, tanpa foto.')).toBeVisible();
    await expect(button(page, 'balik ke deck')).toBeFocused();
    await expectNoCards(page);

    const [picture, ...others] = await picturesOf(page);
    expect(others).toEqual([]);
    expect(picture?.credit).toMatchObject({
      title: 'Rendang Padang',
      source: 'https://commons.wikimedia.org/wiki/File:Rendang_Padang.jpg',
    });
    const [deck] = await decksOf(page);
    expect(deck?.cards.map(({ text, media }) => ({ text, media }))).toEqual([
      { text: 'cilok', media: { kind: 'wiki', mediaId: picture?.id } },
      { text: 'kuda lumping', media: undefined },
    ]);
  });

  test('a link with photos from Wikipedia is not saved while offline', async ({ page, context }) => {
    const asked = await answerWiki(page);
    await openLink(page, await fragmentOf(PICTURED));
    await context.setOffline(true);
    await button(page, 'simpen deck ini').click();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    await expect(preview(page)).toBeVisible();
    await expect(button(page, 'simpen deck ini')).toBeFocused();
    // Said again after another try: only a line that is new in the page is announced.
    const first = await page.getByRole('alert').elementHandle();
    await button(page, 'simpen deck ini').click();
    await expect.poll(() => first?.evaluate((node) => node.isConnected)).toBe(false);
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    expect(asked).toEqual([]);
    await expectNothingStored(page);

    await context.setOffline(false);
    await button(page, 'simpen deck ini').click();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    expect(await picturesOf(page)).toHaveLength(1);
  });

  test('a connection that goes while the photos are downloaded leaves nothing behind', async ({ page, context, errors }) => {
    let cut = () => {};
    const held = new Promise<void>((resolve) => (cut = resolve));
    let downloads = 0;
    await answerWiki(page, async (route, image) => {
      downloads += 1;
      if (downloads === 1) return route.fulfill({ headers: withCors('image/jpeg'), body: image });
      await held;
      await route.abort('internetdisconnected');
    });
    const cards = ['Rendang Padang.jpg', 'Rendang ayam.jpg'].map((file, i) => ({
      text: CARDS[i] ?? '',
      media: { kind: 'wiki', file } as const,
    }));
    await openLink(page, await fragmentOf({ ...PLAIN, cards }));
    await button(page, 'simpen deck ini').click();
    await expect(page.getByRole('status')).toHaveText('ngunduh foto 1 dari 2');
    await expect.poll(() => downloads).toBe(2);
    await context.setOffline(true);
    cut();
    await expect(page.getByRole('alert')).toHaveText(OFFLINE);
    await expect(preview(page)).toBeFocused();
    await expect(button(page, 'simpen deck ini')).toBeVisible();
    await expectNothingStored(page);
    // The browser writes a request that was cut off to the console by itself.
    await expect.poll(() => errors).toEqual([expect.stringContaining('ERR_INTERNET_DISCONNECTED')]);
    errors.length = 0;
  });

  test('a link without photos from Wikipedia is saved offline', async ({ page, context }) => {
    await openLink(page, await fragmentOf(PLAIN));
    await context.setOffline(true);
    await button(page, 'simpen deck ini').click();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    expect(await decksOf(page)).toHaveLength(1);
  });

  test('a link from the editor brings a photo from Wikipedia over, with its credit', async ({ page, browser }) => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const sender = await context.newPage();
    await answerWiki(sender);
    await openSetup(sender);
    await openNewDeck(sender);
    await newCard(sender).fill('rendang');
    await button(sender, 'cari foto').click();
    await button(sender, 'cari').click();
    await button(sender, 'pake foto Rendang').click();
    await expect(sender.getByRole('group', { name: 'kartu baru', exact: true }).locator('img')).toHaveCount(1);
    await button(sender, 'tambah').click();
    await expect(cardCount(sender, 1)).toBeVisible();
    await expect.poll(async () => (await decksOf(sender))[0]?.cards[0]?.media?.kind).toBe('wiki');
    await button(sender, 'bagiin').click();
    await button(sender, 'salin link').click();
    await expect(linkPart(sender).getByRole('status')).toHaveText('link kesalin');
    await expect(linkPart(sender)).not.toContainText('gak ikut di link');
    const link = await sender.evaluate(() => navigator.clipboard.readText());
    await context.close();

    await answerWiki(page);
    await openLink(page, link);
    await expect(line(page, '1 pake foto Wikipedia, diunduh pas disimpen')).toBeVisible();
    await button(page, 'simpen deck ini').click();
    await goOn(page, 'balik ke deck');
    await button(page, 'ubah deck 1 Jan 2026').click();
    await button(page, 'intip').click();
    const card = page.getByRole('listitem').filter({ hasText: 'rendang' });
    await expect(
      card.getByText('"Rendang Padang" oleh Nama Studio, CC BY-SA 4.0, via Wikimedia Commons', { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => card.locator('img').evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0)))
      .toBeGreaterThan(0);
  });

  test('batal gives a download up and stores nothing', async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const asked = await answerWiki(page, async (route, image) => {
      await held;
      await route.fulfill({ headers: withCors('image/jpeg'), body: image }).catch(() => {}); // given up by then
    });
    await openLink(page, await fragmentOf(PICTURED));
    await button(page, 'simpen deck ini').click();
    await expect.poll(() => asked.length).toBe(2); // the lookup and the picture
    const failed = page.waitForEvent('requestfailed');
    await button(page, 'batal').click();
    await failed;
    await expect(preview(page)).toBeFocused();
    await expect(button(page, 'simpen deck ini')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    answer();
    await expectNothingStored(page);

    // It can be saved after all.
    await button(page, 'simpen deck ini').click();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    expect(await picturesOf(page)).toHaveLength(1);
  });

  test('batal also takes out a picture that was already on its way into storage', async ({ page, context }) => {
    await answerWiki(page);
    await openLink(page, await fragmentOf(PICTURED));
    const picture = await watchPictureWrites(page);
    const release = await holdStore(context, STORES.media);
    await button(page, 'simpen deck ini').click();
    await expect.poll(picture).toBe('asked');
    await button(page, 'batal').click();
    await expect(button(page, 'simpen deck ini')).toBeVisible();
    await release();
    await expect.poll(picture).toBe('stored');
    await expectNothingStored(page);
  });

  test('a deck that storage refuses leaves nothing behind', async ({ page }) => {
    await answerWiki(page);
    await openLink(page, await fragmentOf(PICTURED));
    await refuseDeckSaves(page);
    await button(page, 'simpen deck ini').click();
    await expect(page.getByRole('alert')).toHaveText(NOT_SAVED);
    await expect(preview(page)).toBeFocused();
    await expectNothingStored(page);
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();
    await expect(setup(page)).toBeFocused();
    await expect(deckBox(page, NAME)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('a link set on the open page shows on the setup, and waits for the end of a round', async ({ page }) => {
    const fragment = await fragmentOf(PLAIN);
    await openSetup(page);
    await setHash(page, fragment);
    await expect(preview(page)).toBeFocused();
    await button(page, 'gak jadi').click();
    await setHash(page, fragment); // the same one again
    await expect(preview(page)).toBeFocused();
    await page.clock.runFor(SETTLE);
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();

    await settle(page);
    await deckBox(page, /Jajan Mulu/).check();
    await goOn(page, 'mulai');
    await expectPhase(page, 'siap');
    await setHash(page, await fragmentOf({ ...PLAIN, name: 'yang lama' }));
    await setHash(page, fragment);
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await expectPhase(page, 'siap');
    await expect(preview(page)).toHaveCount(0);
    await goOn(page, 'udahan');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('rekap');
    await goOn(page, 'balik');
    await expect(preview(page)).toBeFocused();
    await expect(line(page, NAME)).toBeVisible(); // the latest of the two
  });

  test('a link that arrives while a deck is being saved comes after it', async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await answerWiki(page, async (route, image) => {
      await held;
      await route.fulfill({ headers: withCors('image/jpeg'), body: image });
    });
    await openLink(page, await fragmentOf(PICTURED));
    await button(page, 'simpen deck ini').click();
    await expect(button(page, 'batal')).toBeVisible();
    await setHash(page, await fragmentOf({ ...PLAIN, name: 'yang baru' }));
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    answer();
    await goOn(page, 'balik ke deck');
    await expect(preview(page)).toBeFocused();
    await expect(line(page, 'yang baru')).toBeVisible();
    await page.clock.runFor(SETTLE);
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();
    await expect(deckBox(page, NAME)).toBeChecked();
  });

  /** Sets a second link on the open page, which has to wait. */
  async function setWaiting(page: Page) {
    await setHash(page, await fragmentOf({ ...PLAIN, name: 'yang baru' }));
    await expect.poll(() => new URL(page.url()).hash).toBe('');
  }

  async function expectWaitingAfter(page: Page, name: 'gak jadi' | 'balik') {
    await goOn(page, name);
    await expect(preview(page)).toBeFocused();
    await expect(line(page, 'yang baru')).toBeVisible();
  }

  test('a refused save stays on the screen while another link waits', async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await answerWiki(page, async (route, image) => {
      await held;
      await route.fulfill({ headers: withCors('image/jpeg'), body: image });
    });
    await openLink(page, await fragmentOf(PICTURED));
    await refuseDeckSaves(page);
    await button(page, 'simpen deck ini').click();
    await expect(button(page, 'batal')).toBeVisible();
    await setWaiting(page);
    answer();
    await expect(page.getByRole('alert')).toHaveText(NOT_SAVED);
    await expect(line(page, NAME)).toBeVisible();
    await expect(line(page, 'yang baru')).toHaveCount(0);
    await expectWaitingAfter(page, 'gak jadi');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('batal leads back to the same deck while another link waits', async ({ page }) => {
    await answerWiki(page, () => new Promise(() => {}));
    await openLink(page, await fragmentOf(PICTURED));
    await button(page, 'simpen deck ini').click();
    await expect(button(page, 'batal')).toBeVisible();
    await setWaiting(page);
    await button(page, 'batal').click();
    await expect(preview(page)).toBeFocused();
    await expect(button(page, 'simpen deck ini')).toBeVisible();
    await expect(line(page, NAME)).toBeVisible();
    await expect(line(page, 'yang baru')).toHaveCount(0);
    await expectWaitingAfter(page, 'gak jadi');
  });

  test('a link waits while another one is looked at, and a double tap does not dismiss both', async ({ page }) => {
    await openLink(page, await fragmentOf(PLAIN));
    await setWaiting(page);
    await expect(line(page, NAME)).toBeVisible();
    await expectWaitingAfter(page, 'gak jadi');
    await button(page, 'gak jadi').click();
    await button(page, 'simpen deck ini').click();
    await page.clock.runFor(SETTLE - 1);
    await button(page, 'gak jadi').click();
    await expect(line(page, 'yang baru')).toBeVisible();
    await expectNothingStored(page);
    await page.clock.runFor(1);
    await button(page, 'gak jadi').click();
    await expect(ask(page)).toBeFocused();
  });

  test('a double tap on simpen deck ini does not close the result', async ({ page }) => {
    await openLink(page, await fragmentOf(PLAIN));
    await button(page, 'simpen deck ini').click();
    await button(page, 'balik ke deck').click();
    await page.clock.runFor(SETTLE - 1);
    await button(page, 'balik ke deck').click();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    await page.clock.runFor(1);
    await button(page, 'balik ke deck').click();
    await expect(deckBox(page, NAME)).toBeChecked();
  });

  test('a link waits while the browser asks about the sensors, and for the round after it', async ({ page }) => {
    const allow = await holdSensors(page);
    await openSetup(page);
    await deckBox(page, /Jajan Mulu/).check();
    await goOn(page, 'mulai');
    await setWaiting(page);
    await expect(setup(page)).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    await allow();
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await expectWaitingAfter(page, 'balik');
  });

  test('a link does not interrupt the editor', async ({ page }) => {
    await openSetup(page);
    await makeDeck(page, ['satu']);
    await newCard(page).fill('dua');
    await setWaiting(page);
    await expect(newCard(page)).toHaveValue('dua');
    await expect(newCard(page)).toBeFocused();
    await button(page, 'selesai').click();
    await expect(preview(page)).toBeFocused();
    await expect(line(page, 'yang baru')).toBeVisible();
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();
    await expect(deckBox(page, 'deck 1 Jan 2026')).toBeChecked();
  });

  test('a link does not interrupt the names or the writing of secret cards', async ({ page }) => {
    const title = page.getByRole('heading', { level: 1 });
    const secret = page.getByRole('textbox', { name: 'kartu buat ditebak yang lain', exact: true });
    await openSetup(page);
    await openPlayers(page);
    await addPlayers(page, ['Ani', 'Budi']);
    await cardsChoice(page, '3 kartu').check();
    await setWaiting(page);
    await expect(title).toHaveText('siapa aja yang main');
    await goOn(page, 'lanjut');
    await goOn(page, 'gua Ani, mulai nulis');
    await secret.fill('rahasia');
    await setHash(page, await fragmentOf({ ...PLAIN, name: 'yang baru' }));
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await expect(title).toHaveText('Ani, kartu 1 dari 3');
    await expect(secret).toHaveValue('rahasia');
    await button(page, 'batal').click();
    await expect(title).toHaveText('siapa aja yang main');
    await expectWaitingAfter(page, 'balik');
  });

  test('gak jadi and balik lead back and store nothing', async ({ page }) => {
    await openLink(page, await fragmentOf(PLAIN));
    await button(page, 'gak jadi').click();
    await expect(ask(page)).toBeFocused();
    await expect(box(page)).toHaveValue('');
    await button(page, 'balik').click();
    await expect(setup(page)).toBeFocused();
    await expectNothingStored(page);
    await expect(deckBox(page, NAME)).toHaveCount(0);

    await button(page, 'masukin deck').click();
    await expect(ask(page)).toBeFocused();
    await button(page, 'balik').click();
    await expect(setup(page)).toBeFocused();
  });

  test('a link that was opened while the browser asks about the sensors is offered again after the round', async ({ page }) => {
    const allow = await holdSensors(page);
    await openSetup(page);
    await deckBox(page, /Jajan Mulu/).check();
    await goOn(page, 'mulai');
    await paste(page, await fragmentOf(PLAIN));
    await expect(preview(page)).toBeFocused();
    await allow();
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await goOn(page, 'balik');
    await expect(preview(page)).toBeFocused();
    await expect(line(page, NAME)).toBeVisible();
    await expectNothingStored(page);

    // Once it is turned down it does not come up again.
    await page.clock.runFor(SETTLE);
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();
    await button(page, 'masukin deck').click();
    await expect(box(page)).toHaveValue('');
    await expect(preview(page)).toHaveCount(0);
  });

  test('a deck that was kept while the browser asks about the sensors is not offered again', async ({ page }) => {
    const allow = await holdSensors(page);
    await openSetup(page);
    await deckBox(page, /Jajan Mulu/).check();
    await goOn(page, 'mulai');
    await paste(page, await fragmentOf(PLAIN));
    await button(page, 'simpen deck ini').click();
    await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    await allow();
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await goOn(page, 'balik');
    await expect(ask(page)).toBeFocused();
    await expect(preview(page)).toHaveCount(0);
  });

  test('a deck whose saving ends late does not take away the link that was opened after it', async ({ page, context }) => {
    const allow = await holdSensors(page);
    await openSetup(page);
    await deckBox(page, /Jajan Mulu/).check();
    await goOn(page, 'mulai');
    await paste(page, await fragmentOf(PLAIN));
    await expect(preview(page)).toBeFocused();
    const release = await holdStore(context, STORES.decks);
    await button(page, 'simpen deck ini').click();
    await allow();
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await goOn(page, 'balik');
    await expect(preview(page)).toBeFocused();
    await page.clock.runFor(SETTLE);
    await button(page, 'gak jadi').click();
    await button(page, 'balik').click();

    // The browser asks once more, and the other link is opened before the first deck is stored.
    await page.evaluate(() => {
      const answer = new Promise((resolve) => Reflect.set(window, 'allow', () => resolve('granted')));
      for (const name of ['DeviceOrientationEvent', 'DeviceMotionEvent']) {
        Reflect.set(Reflect.get(window, name), 'requestPermission', () => answer);
      }
    });
    await goOn(page, 'mulai');
    await paste(page, await fragmentOf({ ...PLAIN, name: 'yang baru' }));
    await expect(line(page, 'yang baru')).toBeVisible();
    await release();
    await expect.poll(async () => (await decksOf(page)).map(({ name }) => name)).toEqual([NAME]);
    await allow();
    await expectPhase(page, 'siap');
    await goOn(page, 'udahan');
    await goOn(page, 'balik');
    await expect(preview(page)).toBeFocused();
    await expect(line(page, 'yang baru')).toBeVisible();
  });

  /** That the button is the one filled button there is, in the bar that ends the screen. */
  async function expectMain(page: Page, name: string) {
    const COBALT = 'rgb(36, 56, 255)';
    await expect(button(page, name)).toHaveCSS('background-color', COBALT);
    const filled = await page.getByRole('button').evaluateAll(
      (nodes, colour) => nodes.filter((node) => getComputedStyle(node).backgroundColor === colour).length,
      COBALT,
    );
    expect(filled).toBe(1);
    const { x, y, width, height } = await boxOf(button(page, name));
    const view = page.viewportSize() ?? { width: 0, height: 0 };
    expect(view.height - (y + height)).toBeGreaterThanOrEqual(0);
    expect(view.height - (y + height)).toBeLessThanOrEqual(13);
    const main = await boxOf(page.getByRole('main'));
    expect(x + width).toBeGreaterThan(main.x + main.width / 2); // at the right, as on every screen
  }

  test('the main action of the preview and of the result is the button in the bar', async ({ page }) => {
    await openLink(page, await fragmentOf(PLAIN));
    await page.mouse.move(0, 0);
    await expectMain(page, 'simpen deck ini');
    await button(page, 'simpen deck ini').press('Enter');
    await expect(button(page, 'balik ke deck')).toBeFocused();
    await expectMain(page, 'balik ke deck');
  });

  for (const width of [160, 195, 320, 390]) {
    test(`batal is not under a finger that taps twice at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 660 });
      await answerWiki(page, () => new Promise(() => {}));
      await openLink(page, await fragmentOf(PICTURED));
      const before = [await boxOf(button(page, 'simpen deck ini')), await boxOf(button(page, 'gak jadi'))];
      await button(page, 'simpen deck ini').click();
      const stop = await boxOf(button(page, 'batal'));
      expect(stop.y + stop.height).toBeLessThanOrEqual(660);
      for (const box of before) {
        const apart =
          box.x + box.width <= stop.x || stop.x + stop.width <= box.x || box.y + box.height <= stop.y || stop.y + stop.height <= box.y;
        expect(apart, `${JSON.stringify(box)} and ${JSON.stringify(stop)}`).toBe(true);
      }
    });
  }

  test('why a deck was not kept is in view above the bar on a small screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 330 });
    await openLink(page, await fragmentOf(PLAIN));
    await refuseDeckSaves(page);
    await button(page, 'simpen deck ini').click();
    await expect(page.getByRole('alert')).toHaveText(NOT_SAVED);
    await expect(preview(page)).toBeFocused();
    await expect
      .poll(async () => {
        const reason = await boxOf(page.getByRole('alert'));
        return reason.y + reason.height - (await boxOf(button(page, 'gak jadi'))).y;
      })
      .toBeLessThanOrEqual(0);
  });

  test('buka is as high as the field beside it', async ({ page }) => {
    await openSetup(page);
    await button(page, 'masukin deck').click();
    const [field, open] = [await boxOf(box(page)), await boxOf(button(page, 'buka'))];
    expect(open.y).toBeCloseTo(field.y, 1);
    expect(open.height).toBeCloseTo(field.height, 1);
  });

  const APART = /^deck ini bakal kesimpen di browser ini\./;

  test.describe('on an iPhone', () => {
    test.use({ userAgent: IPHONE });

    test('says that the browser keeps the deck to itself, and copies the link for the app', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const fragment = await fragmentOf(PLAIN);
      await openLink(page, fragment);
      await expect(page.getByText(APART)).toBeVisible();
      await button(page, 'salin link').click();
      await expect(page.getByRole('status')).toHaveText('link kesalin');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toBe(new URL(`/jidatan/${fragment}`, page.url()).href);
    });

    test('shows the link when the browser refuses to copy it', async ({ page }) => {
      await page.addInitScript(() => {
        navigator.clipboard.writeText = () => Promise.reject(new DOMException('refused', 'NotAllowedError'));
      });
      const fragment = await fragmentOf(PLAIN);
      await openLink(page, fragment);
      await button(page, 'salin link').click();
      await expect(page.getByRole('alert')).toHaveText('gak bisa nyalin otomatis. salin sendiri dari kotak ini.');
      await expect(linkField(page)).toBeFocused();
      await expect(linkField(page)).toHaveValue(new URL(`/jidatan/${fragment}`, page.url()).href);
    });

    test('a refusal to copy that comes late leaves the focus where the player went', async ({ page }) => {
      const refuse = await refuseCopyLater(page);
      await openLink(page, await fragmentOf(PLAIN));
      await button(page, 'salin link').click();
      await button(page, 'simpen deck ini').focus();
      await refuse();
      await expect(linkField(page)).toBeVisible();
      await expect(button(page, 'simpen deck ini')).toBeFocused();
    });

    test('says nothing about it in the installed app', async ({ page }) => {
      await page.addInitScript(() => Reflect.set(navigator, 'standalone', true));
      await openLink(page, await fragmentOf(PLAIN));
      await expect(page.getByText(APART)).toHaveCount(0);
    });
  });

  test.describe('on Android', () => {
    test.use({ userAgent: ANDROID });

    test('says nothing about it', async ({ page }) => {
      await openLink(page, await fragmentOf(PLAIN));
      await expect(page.getByText(APART)).toHaveCount(0);
      await expect(button(page, 'salin link')).toHaveCount(0);
    });
  });

  test.describe('from a file', () => {
    const GIF = { kind: 'gif', provider: 'klipy', id: '3891409803962142' } as const;
    const MIXED: SharedDeck = { ...PLAIN, cards: [{ text: 'cilok' }, { text: 'kuda lumping', media: GIF }] };
    const NOT_DECK = 'ini bukan file deck, atau filenya udah diubah. minta file aslinya.';
    const BAD_PHOTO = 'ada foto di file ini yang rusak. gak ada yang disimpen. minta dikirim ulang.';
    const input = (page: Page) => page.locator('input[type="file"]');
    const alert = (page: Page) => page.getByRole('alert');

    async function answerKlipy(page: Page) {
      const still = await readFile(new URL('./fixtures/still.jpg', import.meta.url));
      await page.route(/^https:\/\/api\.klipy\.com\//, (route) =>
        route.fulfill({ headers: withCors('application/json'), body: JSON.stringify(klipyItems) }),
      );
      await page.route(/^https:\/\/static\.klipy\.com\//, (route) =>
        route.fulfill({ headers: withCors('image/jpeg'), body: still }),
      );
    }

    /** From the open editor: downloads the deck as a file to `path`. */
    async function exportTo(page: Page, path: string) {
      await button(page, 'bagiin').click();
      await button(page, 'siapin file').click();
      const downloading = page.waitForEvent('download');
      await goOn(page, 'unduh file');
      await (await downloading).saveAs(path);
    }

    /** From the preview to the editor of the deck. */
    async function saveAndEdit(page: Page) {
      await button(page, 'simpen deck ini').click();
      await goOn(page, 'balik ke deck');
      await button(page, `ubah ${NAME}`).click();
    }

    /** The file that another player makes of a text card, a GIF card and a card with a photo, and that photo. */
    async function sent(browser: Browser, path: string): Promise<{ path: string; photo: number[] }> {
      const context = await browser.newContext();
      const sender = await context.newPage();
      await answerKlipy(sender);
      await openLink(sender, await fragmentOf(MIXED));
      await saveAndEdit(sender);
      await addPhotoCard(sender, 'kucing');
      await expect(cardCount(sender, 3)).toBeVisible();
      await expect.poll(async () => (await decksOf(sender))[0]?.cards.length).toBe(3);
      await exportTo(sender, path);
      const photo = await storedPicture(sender);
      await context.close();
      return { path, photo };
    }

    /** The same file with the last byte of its photo changed. */
    async function damage(path: string): Promise<string> {
      const file = await readFile(path);
      const at = file.length - 22 - 2 * 55 - 1; // before the end record and the directory of two entries
      file[at] = (file[at] ?? 0) ^ 1;
      const damaged = path.replace(/\.zip$/, '-damaged.zip');
      await writeFile(damaged, file);
      return damaged;
    }

    async function pickFile(page: Page, path: string) {
      await button(page, 'masukin deck').click();
      await expect(ask(page)).toBeFocused();
      await input(page).setInputFiles(path);
    }

    test('brings the whole deck over, and makes the same file again', async ({ page, browser }, testInfo) => {
      const { path, photo } = await sent(browser, testInfo.outputPath('deck.zip'));
      await answerKlipy(page);
      await openSetup(page);
      await button(page, 'masukin deck').click();
      await expect(button(page, 'pilih file deck')).toHaveAccessibleDescription(
        'filenya berakhiran .zip. jangan dibuka dulu di aplikasi File: langsung pilih dari sini.',
      );
      const opening = page.waitForEvent('filechooser');
      await button(page, 'pilih file deck').click();
      await (await opening).setFiles(path);
      await expect(preview(page)).toBeFocused();
      for (const text of [NAME, 'peragain', '3 kartu', '1 pake GIF', '1 pake foto']) {
        await expect(line(page, text)).toBeVisible();
      }
      await expectNoCards(page);
      await expect(page.locator('body')).not.toContainText('kucing');
      await expect(button(page, 'salin link')).toHaveCount(0);
      await expectNothingStored(page);

      await button(page, 'simpen deck ini').click();
      await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
      await expect(button(page, 'balik ke deck')).toBeFocused();
      await expectNoCards(page);
      await goOn(page, 'balik ke deck');
      await expect(deckBox(page, NAME)).toBeChecked();
      expect(await storedPicture(page)).toEqual(photo);
      expect(await picturesOf(page)).toMatchObject([{ type: 'image/jpeg', width: 60, height: 40 }]);

      await button(page, `ubah ${NAME}`).click();
      const again = testInfo.outputPath('again.zip');
      await exportTo(page, again);
      expect((await readFile(again)).equals(await readFile(path))).toBe(true);
    });

    test('takes a file whatever it is called', async ({ page, browser }, testInfo) => {
      const { path } = await sent(browser, testInfo.outputPath('deck.bin'));
      await openSetup(page);
      await pickFile(page, path);
      await expect(preview(page)).toBeFocused();
      await button(page, 'simpen deck ini').click();
      await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
    });

    test('drops a file with a damaged photo, and keeps nothing of it', async ({ page, browser }, testInfo) => {
      const { path } = await sent(browser, testInfo.outputPath('deck.zip'));
      await openSetup(page);
      await pickFile(page, await damage(path));
      await expect(preview(page)).toBeFocused();
      await button(page, 'simpen deck ini').click();
      await expect(alert(page)).toHaveText(BAD_PHOTO);
      await expect(ask(page)).toBeFocused();
      await expect(page.getByRole('status')).toHaveText('');
      await expectNothingStored(page);

      await input(page).setInputFiles(path);
      await expect(preview(page)).toBeFocused();
      await expect(alert(page)).toHaveCount(0);
    });

    /** A file with these pictures, one on each card, and nothing wrong around them. */
    async function fileWith(path: string, photos: readonly Buffer[]): Promise<string> {
      const cards = photos.map((_, i) => ({
        text: `kartu ${i}`,
        media: { kind: 'photo', file: photoName(i) } as const,
      }));
      const manifest = Buffer.from(encodeFileDeck({ name: NAME, style: 'jelasin', cards }));
      const contents = [manifest, ...photos];
      const { locals, tail } = zipHeaders(
        contents.map((bytes, i) => ({
          name: i === 0 ? MANIFEST_NAME : photoName(i - 1),
          size: bytes.length,
          crc: crc32(bytes),
        })),
      );
      await writeFile(path, Buffer.concat([...locals.flatMap((local, i) => [local, contents[i] ?? local]), tail]));
      return path;
    }

    const jpeg = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: '#0a7' } }).jpeg().toBuffer();

    for (const [what, bad] of [
      ['is wider than this app makes them', () => jpeg(1281, 20)],
      ['is none behind its first bytes', async () => Buffer.concat([Buffer.of(0xff, 0xd8, 0xff), Buffer.alloc(500, 'x')])],
    ] as const) {
      test(`drops a file with a photo that ${what}`, async ({ page }, testInfo) => {
        await openSetup(page);
        await pickFile(page, await fileWith(testInfo.outputPath('bad.zip'), [await jpeg(60, 40), await bad()]));
        await expect(line(page, '2 pake foto')).toBeVisible();
        await button(page, 'simpen deck ini').click();
        await expect(alert(page)).toHaveText(BAD_PHOTO);
        await expect(ask(page)).toBeFocused();
        await expectNothingStored(page);

        // The largest one it makes is taken.
        await input(page).setInputFiles(await fileWith(testInfo.outputPath('good.zip'), [await jpeg(1280, 20)]));
        await expect(preview(page)).toBeFocused();
        await page.clock.runFor(SETTLE);
        await button(page, 'simpen deck ini').click();
        await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
        expect(await picturesOf(page)).toMatchObject([{ width: 1280, height: 20 }]);
      });
    }

    test('taps meant for batal do nothing where a dropped file leads to', async ({ page }, testInfo) => {
      const pickers: unknown[] = [];
      page.on('filechooser', (chooser) => pickers.push(chooser));
      await openSetup(page);
      const junk = Buffer.concat([Buffer.of(0xff, 0xd8, 0xff), Buffer.alloc(500, 'x')]);
      await pickFile(page, await fileWith(testInfo.outputPath('bad.zip'), [junk]));
      await button(page, 'simpen deck ini').click();
      await expect(alert(page)).toHaveText(BAD_PHOTO);
      await page.clock.runFor(SETTLE - 1);
      await box(page).fill('halo');
      await button(page, 'buka').click();
      await button(page, 'pilih file deck').click();
      await button(page, 'balik').click();
      await expect(ask(page)).toBeVisible();
      await expect(alert(page)).toHaveText(BAD_PHOTO);

      await page.clock.runFor(1);
      const opening = page.waitForEvent('filechooser');
      await button(page, 'pilih file deck').click();
      await opening;
      expect(pickers).toHaveLength(1);
      await button(page, 'balik').click();
      await expect(setup(page)).toBeFocused();
    });

    test('a photo that storage refuses takes the ones before it out again', async ({ page }, testInfo) => {
      await openSetup(page);
      await pickFile(page, await fileWith(testInfo.outputPath('deck.zip'), [await jpeg(60, 40), await jpeg(40, 60)]));
      await expect(preview(page)).toBeFocused();
      await page.evaluate((store) => {
        const put = IDBObjectStore.prototype.put;
        let writes = 0;
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === store) {
            writes += 1;
            Reflect.set(window, 'writes', writes);
            if (writes === 2) throw new DOMException('no room', 'QuotaExceededError');
          }
          return put.apply(this, args);
        };
      }, STORES.media);
      await button(page, 'simpen deck ini').click();
      await expect(alert(page)).toHaveText(NOT_SAVED);
      await expect(preview(page)).toBeFocused();
      expect(await page.evaluate((): unknown => Reflect.get(window, 'writes'))).toBe(2);
      await expectNothingStored(page);

      await button(page, 'simpen deck ini').click();
      await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
      expect(await picturesOf(page)).toHaveLength(2);
    });

    test('a file that is gone while it is being saved leaves nothing behind', async ({ page }, testInfo) => {
      await openSetup(page);
      await pickFile(page, await fileWith(testInfo.outputPath('deck.zip'), [await jpeg(60, 40), await jpeg(40, 60)]));
      await expect(preview(page)).toBeFocused();
      await page.evaluate((store) => {
        const { arrayBuffer } = Blob.prototype;
        const { put } = IDBObjectStore.prototype;
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === store) Reflect.set(window, 'began', true);
          return put.apply(this, args);
        };
        Blob.prototype.arrayBuffer = function () {
          if (Reflect.get(window, 'began')) return Promise.reject(new DOMException('gone', 'NotReadableError'));
          return arrayBuffer.call(this);
        };
      }, STORES.media);
      await button(page, 'simpen deck ini').click();
      await expect(alert(page)).toHaveText('filenya gak kebaca. simpen dulu ke HP, terus pilih lagi.');
      await expect(ask(page)).toBeFocused();
      expect(await page.evaluate((): unknown => Reflect.get(window, 'began'))).toBe(true);
      await expectNothingStored(page);
    });

    test('is saved offline, with its photo', async ({ page, context }, testInfo) => {
      await openSetup(page);
      await pickFile(page, await fileWith(testInfo.outputPath('deck.zip'), [await jpeg(60, 40)]));
      await expect(preview(page)).toBeFocused();
      await context.setOffline(true);
      await button(page, 'simpen deck ini').click();
      await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
      expect(await picturesOf(page)).toHaveLength(1);
    });

    test('says why a file cannot be opened', async ({ page }, testInfo) => {
      const text = testInfo.outputPath('deck.zip');
      await writeFile(text, 'ini cuma catatan belanja, bukan deck.');
      await openSetup(page);
      await pickFile(page, text);
      await expect(alert(page)).toHaveText(NOT_DECK);
      await expect(button(page, 'pilih file deck')).toBeFocused();
      await expect(button(page, 'pilih file deck')).toHaveAccessibleDescription(new RegExp(`^${NOT_DECK}`));

      const huge = testInfo.outputPath('huge.zip');
      await writeFile(huge, '');
      await truncate(huge, 128 * 1024 * 1024 + 1);
      await input(page).setInputFiles(huge);
      await expect(alert(page)).toHaveText(
        'filenya kegedean (maksimal 128 MB), kayaknya bukan file deck. pilih file lain, atau minta dikirim ulang.',
      );
      await writeFile(huge, ''); // the results are kept, and need not be that large

      await page.evaluate(() => {
        Blob.prototype.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
      });
      await input(page).setInputFiles(text);
      await expect(alert(page)).toHaveText('filenya gak kebaca. simpen dulu ke HP, terus pilih lagi.');
      await expectNothingStored(page);
    });

    test('a deck that storage refuses leaves nothing behind, and can be saved again', async ({ page, browser }, testInfo) => {
      const { path } = await sent(browser, testInfo.outputPath('deck.zip'));
      await openSetup(page);
      await pickFile(page, path);
      await refuseDeckSaves(page);
      await button(page, 'simpen deck ini').click();
      await expect(alert(page)).toHaveText(NOT_SAVED);
      await expect(preview(page)).toBeFocused();
      await expectNothingStored(page);
      await allowDeckSaves(page);
      await button(page, 'simpen deck ini').click();
      await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
      expect(await picturesOf(page)).toHaveLength(1);
    });

    test('batal takes out the photo that was on its way into storage', async ({ page, browser, context }, testInfo) => {
      const { path } = await sent(browser, testInfo.outputPath('deck.zip'));
      await openSetup(page);
      await pickFile(page, path);
      await expect(preview(page)).toBeFocused();
      const picture = await watchPictureWrites(page);
      const release = await holdStore(context, STORES.media);
      await button(page, 'simpen deck ini').click();
      await expect(page.getByRole('status')).toHaveText('nyimpen foto 0 dari 1');
      await expect.poll(picture).toBe('asked');
      await button(page, 'batal').click();
      await expect(preview(page)).toBeFocused();
      await expect(button(page, 'simpen deck ini')).toBeVisible();
      await release();
      await expect.poll(picture).toBe('stored');
      await expectNothingStored(page);
      await expect(alert(page)).toHaveCount(0);

      await button(page, 'simpen deck ini').click();
      await expect(line(page, `kesimpen sebagai "${NAME}".`)).toBeVisible();
      expect(await picturesOf(page)).toHaveLength(1);
    });

    test('a photo from Wikipedia keeps its credit, and nothing is asked there', async ({ page, browser }, testInfo) => {
      const path = testInfo.outputPath('deck.zip');
      const context = await browser.newContext();
      const sender = await context.newPage();
      await answerWiki(sender);
      await openLink(sender, await fragmentOf(PICTURED));
      await saveAndEdit(sender);
      await exportTo(sender, path);
      await context.close();

      const asked = await answerWiki(page);
      await openSetup(page);
      await pickFile(page, path);
      await expect(line(page, '1 pake foto')).toBeVisible();
      await saveAndEdit(page);
      await button(page, 'intip').click();
      await expect(
        line(page, '"Rendang Padang" oleh Nama Studio, CC BY-SA 4.0, via Wikimedia Commons'),
      ).toBeVisible();
      expect(asked).toEqual([]);
    });

    test('a link that arrives meanwhile waits until the player leaves the file', async ({ page, browser }, testInfo) => {
      const { path } = await sent(browser, testInfo.outputPath('deck.zip'));
      await openSetup(page);
      await pickFile(page, path);
      await expect(preview(page)).toBeFocused();
      await setWaiting(page);
      await expect(line(page, NAME)).toBeVisible();
      await expectWaitingAfter(page, 'gak jadi');
      await page.clock.runFor(SETTLE);
      await button(page, 'gak jadi').click();

      // Why a file was dropped has to be seen first, too.
      await input(page).setInputFiles(await damage(path));
      await expect(line(page, NAME)).toBeVisible();
      await setWaiting(page);
      await page.clock.runFor(SETTLE);
      await button(page, 'simpen deck ini').click();
      await expect(alert(page)).toHaveText(BAD_PHOTO);
      await expect(ask(page)).toBeFocused();
      await page.clock.runFor(SETTLE);
      await expectWaitingAfter(page, 'balik');
      await expect(alert(page)).toHaveCount(0);
    });

    test.describe('on an iPhone', () => {
      test.use({ userAgent: IPHONE });

      test('says that the browser keeps the deck to itself', async ({ page, browser }, testInfo) => {
        const { path } = await sent(browser, testInfo.outputPath('deck.zip'));
        await openSetup(page);
        await pickFile(page, path);
        await expect(
          line(page, 'deck ini bakal kesimpen di browser ini. kalo mainnya di aplikasi di layar utama, pilih file ini dari sana.'),
        ).toBeVisible();
        await expect(button(page, 'salin link')).toHaveCount(0);
      });

      test('says nothing about it in the installed app', async ({ page, browser }, testInfo) => {
        const { path } = await sent(browser, testInfo.outputPath('deck.zip'));
        await page.addInitScript(() => Reflect.set(navigator, 'standalone', true));
        await openSetup(page);
        await pickFile(page, path);
        await expect(preview(page)).toBeFocused();
        await expect(page.getByText(APART)).toHaveCount(0);
      });
    });
  });
});
