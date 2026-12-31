import { type BrowserContext, type Locator, type Page, type Route, expect } from '@playwright/test';
import sharp from 'sharp';
import commons from '../../src/core/media/fixtures/commons.json' with { type: 'json' };
import searchEn from '../../src/core/media/fixtures/search-en.json' with { type: 'json' };
import searchId from '../../src/core/media/fixtures/search-id.json' with { type: 'json' };
import type { Card, Deck } from '../../src/core/deck/types';
import { DB_NAME, STORES } from '../../src/data/db';
import { PRESETS, presetCredit } from '../../src/presets';
import {
  KILAS,
  answerSwitch,
  boxOf,
  button,
  card,
  cardCount,
  deckBox,
  expectPhase,
  expectTotals,
  goOn,
  holdStore,
  makeDeck,
  newCard,
  openNewDeck,
  openSettings,
  openSetup,
  passCountdown,
  passCover,
  removeCard,
  stage,
  tapReady,
  test,
} from './play-support';

const TODAY = 'deck 1 Jan 2026'; // the name a new deck gets, by the clock of `openSetup`
const NOW = new Date('2026-01-01T11:00:00').getTime(); // where that clock stands
const HOUR = 60 * 60 * 1000;
const UNREADABLE = 'fotonya gak kebaca. coba foto lain.';
const NOT_KEPT = 'fotonya gagal kesimpen di perangkat ini.';

interface Picked {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

interface StoredPicture {
  id: string;
  type: string;
  width: number;
  height: number;
  bytes: Buffer;
  credit?: unknown;
}

const cardField = (page: Page) => page.getByRole('textbox', { name: 'isi kartu', exact: true });
const draftForm = (page: Page) => page.getByRole('group', { name: 'kartu baru', exact: true });
const rowForm = (page: Page) => page.getByRole('group', { name: 'isi kartu', exact: true });
const row = (page: Page, text: string) => page.getByRole('listitem').filter({ hasText: text });
const inside = (part: Locator, name: string) => part.getByRole('button', { name, exact: true });

async function jpeg(width = 60, height = 40, color = '#0a7'): Promise<Picked> {
  const buffer = await sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toBuffer();
  return { name: 'foto.jpg', mimeType: 'image/jpeg', buffer };
}

// Through the button and the picker it opens.
async function pick(page: Page, form: Locator, file: Picked) {
  const opening = page.waitForEvent('filechooser');
  await inside(form, 'foto dari galeri').click();
  await (await opening).setFiles(file);
}

async function pickShown(page: Page, form: Locator, file: Picked) {
  await pick(page, form, file);
  await expectDrawn(form.locator('img'));
}

/** The picture is on the page and its bytes could be read. */
async function expectDrawn(image: Locator) {
  await expect(image).toHaveCount(1);
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0))).toBeGreaterThan(0);
}

/** Writes a record as it is. The page must have opened its database already. */
async function putRaw(page: Page, store: string, record: object) {
  await page.evaluate(
    ({ name, store, record }) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const writing = opening.result.transaction(store, 'readwrite');
          const bytes = new Uint8Array([1, 2, 3]).buffer;
          writing.objectStore(store).put(store === 'media' ? { ...record, bytes } : record);
          writing.onerror = () => reject(writing.error);
          writing.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    { name: DB_NAME, store, record },
  );
}

const orphan = (id: string, createdAt: number) => ({ id, type: 'image/jpeg', width: 4, height: 3, createdAt });

async function storedPictures(page: Page): Promise<StoredPicture[]> {
  const records = await page.evaluate(
    ({ name, store }) =>
      new Promise<{ id: string; type: string; width: number; height: number; bytes: number[]; credit?: unknown }[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const reading = opening.result.transaction(store).objectStore(store).getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            opening.result.close();
            resolve(reading.result.map((record) => ({ ...record, bytes: [...new Uint8Array(record.bytes)] })));
          };
        };
      }),
    { name: DB_NAME, store: STORES.media },
  );
  return records.map((record) => ({ ...record, bytes: Buffer.from(record.bytes) }));
}

const storedIds = async (page: Page) => (await storedPictures(page)).map((picture) => picture.id);

async function onlyPicture(page: Page): Promise<StoredPicture> {
  const [picture, ...others] = await storedPictures(page);
  if (!picture || others.length > 0) throw new Error('not exactly one picture');
  return picture;
}

async function expectNoneStored(page: Page) {
  await expect.poll(() => storedIds(page)).toEqual([]);
}

async function reload(page: Page) {
  await page.reload();
  await expect(button(page, 'bikin deck')).toBeVisible();
}

// The editor on a new deck with one card that has a picture, which is saved.
async function makePictured(page: Page, text = 'kucing'): Promise<string> {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill(text);
  await pickShown(page, draftForm(page), await jpeg());
  await button(page, 'tambah').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
  return (await onlyPicture(page)).id;
}

async function openForm(page: Page, text = 'kucing') {
  await button(page, 'intip').click();
  await button(page, `ubah kartu ${text}`).click();
  await expect(cardField(page)).toBeVisible();
}

// From now on no picture is done before the returned function is called, which waits until that one is stored.
// With `fails` it cannot be encoded after all, and nothing is stored.
async function holdEncoding(page: Page, { fails = false } = {}): Promise<() => Promise<void>> {
  await page.evaluate((failing) => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    const go = new Promise<void>((resolve) => Reflect.set(window, 'encode', resolve));
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) {
      toBlob.call(this, (blob) => void go.then(() => done(failing ? null : blob)), ...rest);
    };
    Reflect.set(window, 'pictureStored', false);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'media') Reflect.set(window, 'pictureStored', true);
      return put.apply(this, args);
    };
  }, fails);
  return async () => {
    await page.evaluate(() => void Reflect.get(window, 'encode')());
    if (fails) return;
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'pictureStored'))).toBe(true);
  };
}

test('a photo goes onto a new card, smaller and without where it was taken', async ({ page }) => {
  const buffer = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#a52' } })
    .withExif({ IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '6/1 12/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '106/1 49/1 0/1' } })
    .jpeg()
    .toBuffer();
  expect(buffer.includes('Exif')).toBe(true);

  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('kucing');
  await pickShown(page, draftForm(page), { name: 'foto.jpg', mimeType: 'image/jpeg', buffer });
  await expect(inside(draftForm(page), 'foto dari galeri')).toBeFocused();
  await button(page, 'tambah').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await expect(draftForm(page).locator('img')).toHaveCount(0);
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();

  const picture = await onlyPicture(page);
  expect(picture).toMatchObject({ type: 'image/jpeg', width: 1280, height: 640 });
  expect(await sharp(picture.bytes).metadata()).toMatchObject({ format: 'jpeg', width: 1280, height: 640 });
  expect(picture.bytes.includes('Exif')).toBe(false);

  await reload(page);
  await button(page, `ubah ${TODAY}`).click();
  await expect(page.locator('img')).toHaveCount(0);
  await button(page, 'intip').click();
  await expectDrawn(row(page, 'kucing').locator('img'));
  await expect(row(page, 'kucing').locator('img')).toHaveAttribute('alt', '');
});

test('a photo taken sideways is stored upright', async ({ page }) => {
  const { buffer, ...rest } = await jpeg(60, 40);
  await openSetup(page);
  await openNewDeck(page);
  const turned = await sharp(buffer).withMetadata({ orientation: 6 }).toBuffer();
  await pickShown(page, draftForm(page), { ...rest, buffer: turned });
  expect(await onlyPicture(page)).toMatchObject({ width: 40, height: 60 });
});

test('what is see-through turns white', async ({ page }) => {
  const buffer = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();
  await openSetup(page);
  await openNewDeck(page);
  await pickShown(page, draftForm(page), { name: 'logo.png', mimeType: 'image/png', buffer });
  const picture = await onlyPicture(page);
  expect(picture.type).toBe('image/jpeg');
  const { data } = await sharp(picture.bytes).raw().toBuffer({ resolveWithObject: true });
  expect([...data.subarray(0, 3)]).toEqual([255, 255, 255]);
});

test('a file that is no picture says so and costs nothing else', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('kucing');
  await pick(page, draftForm(page), { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('bukan foto') });
  await expect(page.getByRole('alert')).toHaveText(UNREADABLE);
  await expect(page.locator('img')).toHaveCount(0);
  await expect(newCard(page)).toHaveValue('kucing');
  await button(page, 'tambah').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoneStored(page);
});

test('a photo that is too large or cannot be encoded says so', async ({ page }) => {
  // One pixel on a screen of 20000 × 20000, by its header.
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  gif.writeUInt16LE(20000, 6);
  gif.writeUInt16LE(20000, 8);
  await openSetup(page);
  await openNewDeck(page);
  await pick(page, draftForm(page), { name: 'peta.gif', mimeType: 'image/gif', buffer: gif });
  await expect(page.getByRole('alert')).toHaveText('fotonya kegedean. coba foto lain.');

  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (done) => done(null);
  });
  await pick(page, draftForm(page), await jpeg());
  await expect(page.getByRole('alert')).toHaveText('fotonya gagal diolah. coba lagi.');
  await expect(page.locator('img')).toHaveCount(0);
  await expectNoneStored(page);
});

test.describe('in the form of a card', () => {
  test('hapus foto takes the picture off once it is saved', async ({ page }) => {
    const id = await makePictured(page);
    await openForm(page);
    await expectDrawn(rowForm(page).locator('img'));

    await inside(rowForm(page), 'hapus foto').click();
    await expect(inside(rowForm(page), 'foto dari galeri')).toBeFocused();
    await expect(rowForm(page).locator('img')).toHaveCount(0);
    await button(page, 'batal').click();
    await expectDrawn(row(page, 'kucing').locator('img'));
    expect(await storedIds(page)).toEqual([id]);

    await button(page, 'ubah kartu kucing').click();
    await inside(rowForm(page), 'hapus foto').click();
    await button(page, 'simpen').click();
    await expect(button(page, 'ubah kartu kucing')).toBeFocused();
    await expect(page.locator('img')).toHaveCount(0);
    await expectNoneStored(page);
  });

  test('a new picture takes the place of the old one', async ({ page }) => {
    const id = await makePictured(page);
    await openForm(page);
    await pick(page, rowForm(page), await jpeg(30, 30));
    await expect.poll(() => storedIds(page)).toHaveLength(2);
    await expect(inside(rowForm(page), 'foto dari galeri')).toBeEnabled();
    await button(page, 'simpen').click();
    await expectDrawn(row(page, 'kucing').locator('img'));
    await expect.poll(() => storedIds(page)).toHaveLength(1);
    const picture = await onlyPicture(page);
    expect(picture.id).not.toBe(id);
    expect(picture.width).toBe(30);
  });

  const leaves: [string, (page: Page) => Promise<void>][] = [
    ['batal', (page) => button(page, 'batal').click()],
    ['Escape', (page) => cardField(page).press('Escape')],
    ['tutup', (page) => button(page, 'tutup daftar kartu').click()],
    ['the form of another card', (page) => button(page, 'ubah kartu anjing').click()],
    ['selesai', (page) => button(page, 'selesai').click()],
  ];
  for (const [name, leave] of leaves) {
    test(`a new picture left behind by ${name} is not kept`, async ({ page }) => {
      const id = await makePictured(page);
      await newCard(page).fill('anjing');
      await button(page, 'tambah').click();
      await openForm(page);
      await pick(page, rowForm(page), await jpeg(30, 30));
      await expect.poll(() => storedIds(page)).toHaveLength(2);
      await expect(inside(rowForm(page), 'foto dari galeri')).toBeEnabled();
      await leave(page);
      await expect.poll(() => storedIds(page)).toEqual([id]);

      await reload(page);
      await button(page, `ubah ${TODAY}`).click();
      await button(page, 'intip').click();
      await expectDrawn(row(page, 'kucing').locator('img'));
    });
  }

  test('removing the card removes its picture', async ({ page }) => {
    await makePictured(page);
    await button(page, 'intip').click();
    await removeCard(page, 'kucing');
    await expect(cardCount(page, 0)).toBeVisible();
    await expectNoneStored(page);
  });

  test('a removal that is not saved keeps the picture', async ({ page }) => {
    const id = await makePictured(page);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'decks') throw new DOMException('no room', 'QuotaExceededError');
        return put.apply(this, args);
      };
    });
    await button(page, 'intip').click();
    await removeCard(page, 'kucing');
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await storedIds(page)).toEqual([id]);
    await reload(page);
    await button(page, `ubah ${TODAY}`).click();
    await button(page, 'intip').click();
    await expectDrawn(row(page, 'kucing').locator('img'));
  });
});

test('deleting the deck removes its pictures', async ({ page }) => {
  await makePictured(page);
  await button(page, 'hapus deck').click();
  await button(page, 'hapus').click();
  await expect(button(page, 'bikin deck')).toBeVisible();
  await expectNoneStored(page);
});

test('a picture on a card that was never added is not kept', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await pickShown(page, draftForm(page), await jpeg());
  const first = (await onlyPicture(page)).id;
  await pick(page, draftForm(page), await jpeg(30, 30));
  await expect.poll(async () => (await storedPictures(page)).map((picture) => picture.width)).toEqual([30]);
  expect(await storedIds(page)).not.toContain(first);

  await inside(draftForm(page), 'hapus foto').click();
  await expect(inside(draftForm(page), 'foto dari galeri')).toBeFocused();
  await expectNoneStored(page);

  await pickShown(page, draftForm(page), await jpeg());
  await button(page, 'balik').click();
  await expect(button(page, 'bikin deck')).toBeVisible();
  await expectNoneStored(page);
});

test('selesai adds the typed card with its picture', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('kucing');
  await pickShown(page, draftForm(page), await jpeg());
  const { id } = await onlyPicture(page);
  await button(page, 'selesai').click();
  await expect(deckBox(page, TODAY)).toBeChecked();
  await reload(page);
  expect(await storedIds(page)).toEqual([id]);
  await button(page, `ubah ${TODAY}`).click();
  await button(page, 'intip').click();
  await expectDrawn(row(page, 'kucing').locator('img'));
});

test('a picture stays closed with its card', async ({ page }) => {
  await makePictured(page);
  await expect(page.locator('img')).toHaveCount(0);
  expect(await page.locator('body').innerHTML()).not.toMatch(/<img|blob:/);
  await button(page, 'intip').click();
  await expectDrawn(row(page, 'kucing').locator('img'));
  await button(page, 'tutup daftar kartu').click();
  expect(await page.locator('body').innerHTML()).not.toMatch(/<img|blob:/);
  await button(page, 'selesai').click();
  await expect(deckBox(page, TODAY)).toBeVisible();
  expect(await page.locator('body').innerHTML()).not.toMatch(/<img|blob:/);
});

test('a picture whose bytes are broken is left out of the row', async ({ page }) => {
  const id = await makePictured(page);
  await putRaw(page, STORES.media, orphan(id, NOW));
  await reload(page);
  await button(page, `ubah ${TODAY}`).click();
  await button(page, 'intip').click();
  await expect(button(page, 'ubah kartu kucing')).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
});

test('a stored picture that cannot be read right now is not called gone', async ({ page }) => {
  await makePictured(page);
  await page.addInitScript(() => {
    const { get } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.get = function (key) {
      if (this.name !== 'media') return get.call(this, key);
      Reflect.set(window, 'pictureRead', true);
      throw new DOMException('no answer', 'UnknownError');
    };
  });
  await reload(page);
  await button(page, `ubah ${TODAY}`).click();
  await openForm(page);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'pictureRead'))).toBe(true);
  await expect(inside(rowForm(page), 'hapus foto')).toBeVisible();
  // As long as a line that comes up late would take.
  await expect(page.getByText(/^fotonya udah gak ada/).waitFor({ timeout: 500 })).rejects.toThrow();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('img')).toHaveCount(0);
});

test('storage that refuses the picture leaves the card as text', async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'media') throw new DOMException('no room', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await openSetup(page);
  await openNewDeck(page);
  await newCard(page).fill('kucing');
  await pick(page, draftForm(page), await jpeg());
  await expect(page.getByRole('alert')).toHaveText(NOT_KEPT);
  await expect(page.locator('img')).toHaveCount(0);
  await button(page, 'tambah').click();
  await expect(cardCount(page, 1)).toBeVisible();
  await button(page, 'intip').click();
  await expect(row(page, 'kucing')).toBeVisible();
});

test.describe('while a photo is being prepared', () => {
  const busy = (page: Page) => page.getByRole('status').filter({ hasText: 'lagi nyiapin foto' });

  const FAILED = 'fotonya gagal diolah. coba lagi.';

  test('the draft cannot be added, nor the editor left', async ({ page }) => {
    await openSetup(page);
    await makeDeck(page, ['anjing']);
    const release = await holdEncoding(page);
    await newCard(page).fill('kucing');
    await pick(page, draftForm(page), await jpeg());
    await expect(busy(page)).toBeFocused();
    for (const name of ['foto dari galeri', 'tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeDisabled();
    await expect(button(page, 'hapus deck')).toBeEnabled();
    await newCard(page).press('Enter');
    await expect(newCard(page)).toHaveValue('kucing');
    await expect(cardCount(page, 1)).toBeVisible();

    await release();
    await expect(busy(page)).toHaveCount(0);
    for (const name of ['foto dari galeri', 'tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
    await expect(newCard(page)).toBeFocused();
    await button(page, 'tambah').click();
    await expect(cardCount(page, 2)).toBeVisible();
    await button(page, 'intip').click();
    await expectDrawn(row(page, 'kucing').locator('img'));
    await expect(row(page, 'anjing').locator('img')).toHaveCount(0);
  });

  test('a card being changed cannot be saved, nor the editor left', async ({ page }) => {
    await makePictured(page);
    await openForm(page);
    const release = await holdEncoding(page);
    await pick(page, rowForm(page), await jpeg(20, 20));
    await expect(busy(page)).toBeFocused();
    for (const name of ['simpen', 'selesai', 'balik']) await expect(button(page, name)).toBeDisabled();
    for (const name of ['batal', 'tambah', 'hapus deck']) await expect(button(page, name)).toBeEnabled();
    await cardField(page).press('Enter');
    await expect(cardField(page)).toBeVisible();

    await release();
    await expect(button(page, 'selesai')).toBeEnabled();
    await button(page, 'simpen').click();
    await expect.poll(async () => (await storedPictures(page)).map((picture) => picture.width)).toEqual([20]);
    await expectDrawn(row(page, 'kucing').locator('img'));
  });

  test('one that fails says so in the form it was picked in', async ({ page }) => {
    const id = await makePictured(page);
    await newCard(page).fill('anjing');
    const release = await holdEncoding(page, { fails: true });
    await pick(page, draftForm(page), await jpeg());
    await expect(button(page, 'tambah')).toBeDisabled();
    await release();
    await expect(draftForm(page).getByRole('alert')).toHaveText(FAILED);
    await expect(inside(draftForm(page), 'foto dari galeri')).toBeFocused();
    await expect(newCard(page)).toHaveValue('anjing');
    await expect(button(page, 'selesai')).toBeEnabled();
    await button(page, 'tambah').click();
    await expect(page.getByRole('alert')).toHaveCount(0);

    await openForm(page);
    const releaseRow = await holdEncoding(page, { fails: true });
    await pick(page, rowForm(page), await jpeg());
    await expect(button(page, 'simpen')).toBeDisabled();
    await releaseRow();
    await expect(rowForm(page).getByRole('alert')).toHaveText(FAILED);
    await expect(button(page, 'simpen')).toBeEnabled();
    await expect(button(page, 'selesai')).toBeEnabled();
    expect(await storedIds(page)).toEqual([id]);
  });

  test('one that never loads is given up', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    await page.evaluate(() => {
      const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      if (!src) throw new Error('no src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set: () => {} });
      Reflect.set(window, 'loadAgain', () => Object.defineProperty(HTMLImageElement.prototype, 'src', src));
    });
    await pick(page, draftForm(page), await jpeg());
    await expect(busy(page)).toBeVisible();
    await page.clock.runFor(29_000);
    for (const name of ['selesai', 'balik']) await expect(button(page, name)).toBeDisabled();
    await page.clock.runFor(1_100);
    await expect(draftForm(page).getByRole('alert')).toHaveText(UNREADABLE);
    for (const name of ['foto dari galeri', 'tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
    await expectNoneStored(page);

    await page.evaluate(() => void Reflect.get(window, 'loadAgain')());
    await pickShown(page, draftForm(page), await jpeg());
    await expect(page.getByRole('alert')).toHaveCount(0);
    await button(page, 'balik').click();
    await expect(button(page, 'bikin deck')).toBeVisible();
  });

  test('batal lets go of it', async ({ page }) => {
    const id = await makePictured(page);
    await openForm(page);
    const release = await holdEncoding(page);
    await pick(page, rowForm(page), await jpeg(30, 30));
    await expect(button(page, 'selesai')).toBeDisabled();
    await button(page, 'batal').click();
    await expect(button(page, 'ubah kartu kucing')).toBeFocused();
    await expect(button(page, 'selesai')).toBeEnabled();
    // The same card again: what was picked before does not turn up in its new form.
    await button(page, 'ubah kartu kucing').click();
    await release();
    await expect.poll(() => storedIds(page)).toEqual([id]);
    await expect(button(page, 'simpen')).toBeEnabled();
  });

  test('deleting the deck lets go of it', async ({ page }) => {
    await openSetup(page);
    await makeDeck(page, ['anjing']);
    const release = await holdEncoding(page);
    await pick(page, draftForm(page), await jpeg());
    await expect(busy(page)).toBeVisible();
    await button(page, 'hapus deck').click();
    await button(page, 'hapus').click();
    await expect(button(page, 'bikin deck')).toBeVisible();
    await release();
    await expectNoneStored(page);
  });

  test('one that ends in an error nobody expected says so too', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    await newCard(page).fill('kucing');
    await page.evaluate(() => {
      crypto.randomUUID = () => {
        throw new Error('no ids');
      };
    });
    await pick(page, draftForm(page), await jpeg());
    await expect(draftForm(page).getByRole('alert')).toHaveText(FAILED);
    await expect(busy(page)).toHaveCount(0);
    await expect(inside(draftForm(page), 'foto dari galeri')).toBeFocused();
    for (const name of ['foto dari galeri', 'tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
    await expectNoneStored(page);
  });

  for (const name of ['tambah', 'selesai', 'balik']) {
    test(`the focus on ${name} waits on the busy line`, async ({ page }) => {
      await openSetup(page);
      await openNewDeck(page);
      const release = await holdEncoding(page);
      await button(page, name).focus();
      // Straight into the input, since a click on its button would move the focus there.
      await draftForm(page).locator('input[type=file]').setInputFiles(await jpeg());
      await expect(button(page, name)).toBeDisabled();
      await expect(busy(page)).toBeFocused();
      await release();
      await expect(button(page, name)).toBeFocused();
    });
  }
});

test.describe('pictures no card points at', () => {
  test('go on the next visit once they are a day old', async ({ page }) => {
    const id = await makePictured(page);
    await putRaw(page, STORES.media, orphan('lama', NOW - 25 * HOUR));
    await putRaw(page, STORES.media, orphan('baru', NOW - HOUR));
    await reload(page);
    await expect.poll(async () => (await storedIds(page)).sort()).toEqual(['baru', id].sort());
  });

  test('stay while a stored deck cannot be read', async ({ page }) => {
    await page.addInitScript(() => {
      // Set once the pictures are being gone through, which only a sweep does.
      const openCursor = IDBObjectStore.prototype.openCursor;
      IDBObjectStore.prototype.openCursor = function (...args) {
        if (this.name === 'media') Reflect.set(window, 'swept', true);
        return openCursor.apply(this, args);
      };
    });
    await openSetup(page);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'swept'))).toBe(true);
    await putRaw(page, STORES.media, orphan('lama', NOW - 25 * HOUR));
    await putRaw(page, STORES.decks, { id: 'deck:rusak', name: '', cards: [{ media: { kind: 'photo', mediaId: 'lama' } }] });
    await makeDeck(page, ['satu']);
    await reload(page);
    await expect(deckBox(page, TODAY)).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, 'swept'))).toBeUndefined();
    expect(await storedIds(page)).toEqual(['lama']);
  });
});

test('a computer has no camera button', async ({ page }) => {
  await openSetup(page);
  await openNewDeck(page);
  await expect(button(page, 'foto dari galeri')).toBeVisible();
  await expect(button(page, 'kamera')).toHaveCount(0);
});

test.describe('on Android', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36' });

  test('the camera button takes a photo', async ({ page }) => {
    await openSetup(page);
    await openNewDeck(page);
    const opening = page.waitForEvent('filechooser');
    await button(page, 'kamera').click();
    const chooser = await opening;
    expect(await chooser.element().getAttribute('capture')).toBe('environment');
    await chooser.setFiles(await jpeg());
    await expectDrawn(draftForm(page).locator('img'));
    await expect(button(page, 'kamera')).toBeFocused();
  });

  test('the buttons under a card stand in two columns on a phone, below the picture', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openSetup(page);
    await openNewDeck(page);
    await pickShown(page, draftForm(page), await jpeg());
    const names = ['foto dari galeri', 'kamera', 'cari foto'];
    const [gallery, camera, search] = await Promise.all(names.map((name) => boxOf(inside(draftForm(page), name))));
    const remove = await boxOf(inside(draftForm(page), 'hapus foto'));
    const picture = await boxOf(draftForm(page).locator('img'));
    expect(gallery.y).toBeGreaterThanOrEqual(picture.y + picture.height);
    expect(camera.y).toBe(gallery.y);
    expect(search.y).toBeGreaterThanOrEqual(gallery.y + gallery.height);
    expect(search.x).toBe(gallery.x);
    expect([gallery.x, camera.x]).toContain(remove.x);

    // With more room they follow the picture on its line.
    await page.setViewportSize({ width: 800, height: 800 });
    const [wide, first] = [await boxOf(draftForm(page).locator('img')), await boxOf(inside(draftForm(page), names[0]))];
    expect(first.y).toBeLessThan(wide.y + wide.height);
    expect(first.x).toBeGreaterThan(wide.x + wide.width);
  });
});

// From the setup, with the deck ticked, to the first card.
async function playFirst(page: Page): Promise<string> {
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
  return passCountdown(page);
}

async function answer(page: Page) {
  await button(page, 'benar').click();
  await page.clock.runFor(KILAS);
}

async function backToSetup(page: Page) {
  await goOn(page, 'balik');
  await expect(button(page, 'bikin deck')).toBeVisible();
}

/** How wide the room for the text is, and how large the text in it. */
const textSize = (page: Page) =>
  card(page).evaluate((node) => ({
    width: node.getBoundingClientRect().width,
    font: parseFloat(getComputedStyle(node).fontSize),
  }));
type TextSize = Awaited<ReturnType<typeof textSize>>;

// Plays a deck with these two cards from the setup and back, in whatever order they come up.
async function playBoth(page: Page, look: (text: string) => Promise<void>) {
  const first = await playFirst(page);
  await look(first);
  await answer(page);
  const second = await passCover(page);
  expect(second).not.toBe(first);
  await look(second);
  await answer(page);
  await expectTotals(page, 2, 0, 0);
  await backToSetup(page);
}

// From the setup and back: gives the card `kucing` of the only deck a photo.
async function addPhoto(page: Page) {
  await button(page, `ubah ${TODAY}`).click();
  await openForm(page);
  await pickShown(page, rowForm(page), await jpeg());
  await button(page, 'simpen').click();
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
  await goOn(page, 'selesai');
  await expect(deckBox(page, TODAY)).toBeChecked();
}

/** The picture is in the left half of the stage and the text in the right one. */
async function expectSideBySide(page: Page) {
  await expectDrawn(stage(page).locator('img'));
  const [whole, picture, text] = [
    await boxOf(stage(page)),
    await boxOf(stage(page).locator('img')),
    await boxOf(card(page)),
  ];
  const middle = whole.x + whole.width / 2;
  expect(picture.x).toBeGreaterThanOrEqual(whole.x);
  expect(picture.x + picture.width).toBeLessThanOrEqual(middle);
  expect(text.x).toBeGreaterThanOrEqual(middle);
  expect(text.x + text.width).toBeLessThanOrEqual(whole.x + whole.width);
  for (const box of [picture, text]) {
    expect(box.y).toBeGreaterThanOrEqual(whole.y);
    expect(box.y + box.height).toBeLessThanOrEqual(whole.y + whole.height);
  }
  expect(picture.width).toBeGreaterThan(whole.width / 3);
  expect(picture.height).toBeGreaterThan(whole.height / 2);
}

async function removeStored(page: Page, id: string) {
  await page.evaluate(
    ({ name, store, key }) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const removing = opening.result.transaction(store, 'readwrite');
          removing.objectStore(store).delete(key);
          removing.onerror = () => reject(removing.error);
          removing.oncomplete = () => {
            opening.result.close();
            resolve();
          };
        };
      }),
    { name: DB_NAME, store: STORES.media, key: id },
  );
}

test.describe('on the stage', () => {
  test('a picture is next to its text, and a card without one has all the room', async ({ page }) => {
    await page.addInitScript(() => {
      const live = new Set<string>();
      Reflect.set(window, 'liveUrls', live);
      const { createObjectURL, revokeObjectURL } = URL;
      URL.createObjectURL = (source) => {
        const url = createObjectURL.call(URL, source);
        live.add(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        live.delete(url);
        revokeObjectURL.call(URL, url);
      };
    });
    const liveUrls = () => page.evaluate(() => (Reflect.get(window, 'liveUrls') as Set<string>).size);
    await openSetup(page);
    await makeDeck(page, ['kucing', 'anjing']);
    await button(page, 'selesai').click();
    const plain: Record<string, TextSize> = {};
    await playBoth(page, async (text) => {
      plain[text] = await textSize(page);
    });

    await addPhoto(page);
    await expect.poll(liveUrls).toBe(0);
    await playBoth(page, async (text) => {
      if (text === 'kucing') {
        await expectSideBySide(page);
        const picture = stage(page).locator('img');
        await expect(picture).toHaveAttribute('alt', '');
        await expect(picture).toHaveAttribute('draggable', 'false');
        expect(await picture.evaluate((img) => getComputedStyle(img).pointerEvents)).toBe('none');
        // Fitted to the narrower room, and not left at the size it had before.
        await expect.poll(async () => (await textSize(page)).width).toBeLessThan(plain[text].width / 2);
        expect(await card(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        expect(await liveUrls()).toBe(1);
      } else {
        await expect(page.locator('img')).toHaveCount(0);
        expect(await textSize(page)).toEqual(plain[text]);
      }
    });
    await expect.poll(liveUrls).toBe(0);

    // The URLs of the first session are gone, so the second one makes its own.
    await playBoth(page, async (text) => {
      if (text === 'kucing') await expectSideBySide(page);
    });
  });

  test('the picture is on the answer, and on no screen between two cards', async ({ page }) => {
    await makePictured(page);
    await newCard(page).fill('anjing');
    await button(page, 'tambah').click();
    await button(page, 'selesai').click();
    await openSettings(page);
    await answerSwitch(page).check();
    await goOn(page, 'mulai');
    for (let n = 0; n < 2; n++) {
      await expectPhase(page, 'siap');
      await expect(page.locator('img')).toHaveCount(0);
      await tapReady(page);
      await expectPhase(page, 'hitung');
      await expect(page.locator('img')).toHaveCount(0);
      const text = await passCountdown(page);
      if (text === 'kucing') await expectSideBySide(page);
      await button(page, 'benar').click();
      await expectPhase(page, 'kilas');
      await expect(page.locator('img')).toHaveCount(0);
      await page.clock.runFor(KILAS);
      await expectPhase(page, 'jawaban');
      await expect(card(page)).toHaveText(text);
      if (text === 'kucing') await expectSideBySide(page);
      else await expect(page.locator('img')).toHaveCount(0);
      await stage(page).click();
    }
    await expectTotals(page, 2, 0, 0);
    // A photo of one's own has no credit.
    await expect(page.getByRole('heading', { name: 'kredit foto' })).toHaveCount(0);
  });

  const lost: [string, (page: Page, id: string) => Promise<void>, attempts: number][] = [
    ['whose record is gone', removeStored, 0],
    ['whose bytes are no picture', (page, id) => putRaw(page, STORES.media, orphan(id, NOW)), 1],
  ];
  for (const [name, spoil, attempts] of lost) {
    test(`a card ${name} plays as text`, async ({ page }) => {
      await page.addInitScript(() => {
        Reflect.set(window, 'broken', 0);
        const count = (event: Event) => {
          if (event.target instanceof HTMLImageElement) Reflect.set(window, 'broken', Reflect.get(window, 'broken') + 1);
        };
        document.addEventListener('error', count, true); // which does not bubble
      });
      await openSetup(page);
      await makeDeck(page, ['kucing']);
      await button(page, 'selesai').click();
      await playFirst(page);
      const plain = await textSize(page);
      await answer(page);
      await backToSetup(page);

      await addPhoto(page);
      await spoil(page, (await onlyPicture(page)).id);
      await playFirst(page);
      // The browser has tried the picture by then, where there is one to try.
      await expect.poll(() => page.evaluate(() => Reflect.get(window, 'broken'))).toBe(attempts);
      await expect(page.locator('img')).toHaveCount(0);
      await expect.poll(() => textSize(page)).toEqual(plain);
      await answer(page);
      await expectTotals(page, 1, 0, 0);
    });
  }

  test('a photo shows again after main lagi', async ({ page }) => {
    await makePictured(page);
    await button(page, 'selesai').click();
    await playFirst(page);
    await expectSideBySide(page);
    await answer(page);
    await expectTotals(page, 1, 0, 0);
    await goOn(page, 'main lagi');
    await expectPhase(page, 'siap');
    await tapReady(page);
    expect(await passCountdown(page)).toBe('kucing');
    await expectSideBySide(page);
  });

  test('a picture that is read too late does not show on the next card', async ({ page, context }) => {
    const widths: Record<string, number> = { kucing: 60, anjing: 30 };
    await openSetup(page);
    await openNewDeck(page);
    for (const [text, width] of Object.entries(widths)) {
      await newCard(page).fill(text);
      await pickShown(page, draftForm(page), await jpeg(width, 30));
      await button(page, 'tambah').click();
      await expect(draftForm(page).locator('img')).toHaveCount(0);
    }
    await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
    await button(page, 'selesai').click();

    const release = await holdStore(context, STORES.media);
    const first = await playFirst(page);
    await expect(page.locator('img')).toHaveCount(0);
    await answer(page);
    const second = await passCover(page);
    expect(second).not.toBe(first);
    await expect(page.locator('img')).toHaveCount(0);

    // Every picture that is on the stage from here on, for however short a time.
    await page.evaluate(() => {
      const shown = new Set<string>();
      Reflect.set(window, 'shown', shown);
      new MutationObserver(() => {
        for (const { src } of document.images) shown.add(src);
      }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
    });
    await release();
    const picture = stage(page).locator('img');
    await expectDrawn(picture);
    expect(await picture.evaluate((img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0))).toBe(widths[second]);
    const shown = await page.evaluate(() => [...(Reflect.get(window, 'shown') as Set<string>)]);
    expect(shown).toEqual([await picture.getAttribute('src')]);
  });

  test('a photo shows offline after a reload', async ({ page, context }) => {
    await makePictured(page);
    await button(page, 'selesai').click();
    await expect(deckBox(page, TODAY)).toBeChecked();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await reload(page);
    await expect(deckBox(page, TODAY)).toBeChecked();
    await playFirst(page);
    await expectSideBySide(page);
  });
});

test.describe('a built-in picture', () => {
  const pictured = (deck: Deck) => deck.cards.filter(({ media }) => media?.kind === 'preset');
  const [most] = [...PRESETS].sort((a, b) => pictured(b).length - pictured(a).length);

  function fileOf(card: Card): string {
    if (card.media?.kind !== 'preset') throw new Error(`no built-in picture: ${card.text}`);
    return card.media.file;
  }

  function titleOf(card: Card): string {
    const credit = presetCredit(fileOf(card));
    if (!credit) throw new Error(`no credit: ${card.text}`);
    return credit.title;
  }

  test('is on the stage and credited on the recap', async ({ page, request }) => {
    const byText = new Map(pictured(most).map((one) => [one.text, one]));
    await openSetup(page);
    await deckBox(page, most.name).check();
    let text = await playFirst(page);
    while (!byText.has(text)) {
      await expect(stage(page).locator('img')).toHaveCount(0);
      await answer(page);
      text = await passCover(page);
    }
    const shown = byText.get(text);
    if (!shown) throw new Error('no picture came up');
    await expectSideBySide(page);
    const src = await stage(page).locator('img').getAttribute('src');
    expect(src).toBe(`/preset-img/${fileOf(shown)}`);
    const served = await request.get(src ?? '');
    expect(served.headers()['cache-control']).toBe('public, max-age=31536000, immutable');

    await answer(page);
    await button(page, 'udahan').click();
    const credits = page.getByRole('list', { name: 'kredit foto', exact: true });
    await expect(credits.getByRole('listitem')).toHaveCount(1);
    const link = credits.getByRole('link', { name: titleOf(shown), exact: true });
    await expect(link).toHaveAttribute('href', /^https:\/\/commons\.wikimedia\.org\//);
  });

  test.describe('that comes after its card has gone', () => {
    // The worker would answer for the pictures before the test can hold them.
    test.use({ serviceWorkers: 'block' });

    const image = (page: Page) => stage(page).locator('img');

    /** Holds what the stage asks for, by path. The head start of the session is let through. */
    async function holdImages(page: Page): Promise<Map<string, Route>> {
      const held = new Map<string, Route>();
      await page.route('**/preset-img/**', async (route) => {
        const request = route.request();
        if (request.resourceType() === 'image') held.set(new URL(request.url()).pathname, route);
        else await route.continue();
      });
      return held;
    }

    // From a card that is on screen, whose text is `text`, to the first one from there on that has a picture.
    async function toPictured(page: Page, text: string): Promise<void> {
      const texts = new Set(pictured(most).map((one) => one.text));
      while (!texts.has(text)) {
        await answer(page);
        text = await passCover(page);
      }
      await expect(image(page)).toHaveCount(1);
    }

    /** The held request for the picture on the stage. */
    async function requestOf(page: Page, held: Map<string, Route>): Promise<Route> {
      const src = (await image(page).getAttribute('src')) ?? '';
      await expect.poll(() => held.has(src)).toBe(true);
      const route = held.get(src);
      if (!route) throw new Error(`not asked for: ${src}`);
      return route;
    }

    /** How much of the room for the card the box of its text takes, from 0 to 1. */
    const textShare = (page: Page) =>
      card(page).evaluate((node) => {
        const box = node.parentElement;
        const room = box?.parentElement;
        if (!box || !room) throw new Error('no room around the card');
        return box.getBoundingClientRect().width / room.getBoundingClientRect().width;
      });

    const lateEvents: ['load' | 'error', (route: Route) => Promise<void>][] = [
      ['load', (route) => route.continue()],
      ['error', (route) => route.abort()],
    ];
    for (const [name, finish] of lateEvents) {
      test(`changes nothing on the next card with its ${name}`, async ({ page, errors }) => {
        const held = await holdImages(page);
        await openSetup(page);
        await deckBox(page, most.name).check();
        await toPictured(page, await playFirst(page));
        const first = await requestOf(page, held);
        // After the listeners of the stage, so that they have run once this has.
        await image(page).evaluate((img, type) => {
          img.addEventListener(type, () => void Reflect.set(window, 'late', true));
        }, name);

        await answer(page);
        await toPictured(page, await passCover(page));
        const second = await requestOf(page, held);
        expect(second).not.toBe(first);
        expect(await textShare(page)).toBeCloseTo(1);

        await finish(first);
        await expect.poll(() => page.evaluate(() => Reflect.get(window, 'late'))).toBe(true);
        await expect(image(page)).toHaveCount(1);
        await expect(image(page)).toBeHidden();
        expect(await textShare(page)).toBeCloseTo(1);

        await second.continue();
        await expect(image(page)).toBeVisible();
        await expectSideBySide(page);
        // The browser writes a request that failed to the console by itself.
        expect(errors).toEqual(name === 'error' ? [expect.stringContaining('net::ERR_FAILED')] : []);
        errors.length = 0;
      });
    }
  });

  test('is not asked for by the setup', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/preset-img/')) asked.push(request.url());
    });
    await openSetup(page);
    await expect(page.locator('[data-sample]')).toHaveCount(PRESETS.length);
    await deckBox(page, most.name).check();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('img')).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test('that is not in the table any more is neither asked for nor shown', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/preset-img/')) asked.push(request.url());
    });
    await openSetup(page);
    const media = { kind: 'preset', file: 'jajan-mulu/rendang-00000000.webp' };
    const cards = [{ id: 'card:lama', text: 'rendang', media }];
    await putRaw(page, STORES.decks, { id: 'deck:lama', name: 'salinan lama', style: 'jelasin', createdAt: NOW, updatedAt: NOW, cards });
    await reload(page);
    await deckBox(page, 'salinan lama').check();
    expect(await playFirst(page)).toBe('rendang');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('img')).toHaveCount(0);
    await answer(page);
    await expectTotals(page, 1, 0, 0);
    await expect(page.getByRole('heading', { name: 'kredit foto' })).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test('that was replaced since says so in the form of its card', async ({ page }) => {
    const GONE = 'fotonya udah gak ada. pilih foto lain, atau hapus fotonya.';
    const cards = [
      { id: 'card:lama', text: 'rendang', media: { kind: 'preset', file: 'jajan-mulu/rendang-00000000.webp' } },
      { ...pictured(most)[0], id: 'card:baru', text: 'yang ada' },
    ];
    await openSetup(page);
    await putRaw(page, STORES.decks, { id: 'deck:lama', name: 'salinan lama', style: 'jelasin', createdAt: NOW, updatedAt: NOW, cards });
    await reload(page);
    await button(page, 'ubah salinan lama').click();
    await openForm(page, 'yang ada');
    await expectDrawn(rowForm(page).locator('img'));
    await expect(page.getByText(GONE)).toHaveCount(0);
    await button(page, 'batal').click();

    await button(page, 'ubah kartu rendang').click();
    await expect(rowForm(page).getByRole('alert')).toHaveText(GONE);
    await expect(rowForm(page).locator('img')).toHaveCount(0);
    await inside(rowForm(page), 'hapus foto').click();
    await expect(page.getByText(GONE)).toHaveCount(0);
    await expect(inside(rowForm(page), 'foto dari galeri')).toBeFocused();
  });

  test('comes along with its credit into a copy of the deck', async ({ page }) => {
    const [first] = pictured(most);
    await openSetup(page);
    await openNewDeck(page);
    await page.getByRole('combobox', { name: 'pilih deck', exact: true }).selectOption(most.name);
    await button(page, 'salin kartunya').click();
    await expect(cardCount(page, most.cards.length)).toBeVisible();
    await expect(page.locator('img')).toHaveCount(0);
    await button(page, 'intip').click();
    const copied = page.getByRole('listitem').filter({ has: button(page, `ubah kartu ${first.text}`) });
    await expectDrawn(copied.locator('img'));
    await expect(copied.locator('img')).toHaveAttribute('src', `/preset-img/${fileOf(first)}`);
    await expect(copied.getByRole('link', { name: titleOf(first), exact: true })).toBeVisible();
  });
});

const IMAGE_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];
const LARGE = '/960px-'; // in the address of the picture that is downloaded, and not in that of a thumbnail

/** What stands in for Wikipedia. The answers can be changed during a test. */
interface Wiki {
  asked: URL[]; // the requests so far, in order
  search: 'found' | 'nothing' | 'limit' | 'silent'; // 'silent' never answers
  download: (route: Route) => Promise<void>;
}

const withCors = (contentType: string) => ({ 'access-control-allow-origin': '*', 'content-type': contentType });

async function answerWiki(context: BrowserContext, home: string, wiki: Wiki, strays: string[]) {
  const thumbnail = (await jpeg()).buffer;
  const reply = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, headers: withCors('application/json'), body: JSON.stringify(body) });
  const search = async (route: Route, found: unknown) => {
    if (wiki.search === 'silent') return;
    if (wiki.search === 'limit') return route.fulfill({ status: 429, headers: withCors('text/plain'), body: 'slow down' });
    return reply(route, wiki.search === 'found' ? found : { batchcomplete: true });
  };
  await context.route(
    (url) => url.protocol.startsWith('http') && url.origin !== home,
    (route) => {
      const url = new URL(route.request().url());
      const { host, pathname } = url;
      wiki.asked.push(url);
      switch (host) {
        case 'id.wikipedia.org':
          return search(route, searchId);
        case 'en.wikipedia.org':
          return search(route, searchEn);
        case 'commons.wikimedia.org':
          return reply(route, commons);
        case 'upload.wikimedia.org':
        case 'thumb.wikimedia.org':
          if (pathname.includes(LARGE)) return wiki.download(route);
          return route.fulfill({ headers: withCors('image/jpeg'), body: thumbnail });
        default:
          strays.push(host);
          return route.abort();
      }
    },
  );
}

const wikiTest = test.extend<{ wiki: Wiki }>({
  // For every test, so that none reaches the network by leaving it out.
  wiki: [
    async ({ context, baseURL }, use) => {
      const { buffer } = await jpeg(1600, 800);
      const wiki: Wiki = {
        asked: [],
        search: 'found',
        download: (route) => route.fulfill({ headers: withCors('image/jpeg'), body: buffer }),
      };
      const strays: string[] = [];
      await answerWiki(context, new URL(baseURL ?? '').origin, wiki, strays);
      await use(wiki);
      expect(strays).toEqual([]);
    },
    { auto: true },
  ],
});

wikiTest.describe('a picture from Wikipedia', () => {
  const FILE_PAGE = 'https://commons.wikimedia.org/wiki/File:Rendang_Padang.jpg';
  const CREDIT = '"Rendang Padang" oleh Nama Studio, CC BY-SA 4.0, via Wikimedia Commons';
  const FAILED = 'gagal ngambil foto. coba lagi bentar.';
  const query = (page: Page) => page.getByRole('textbox', { name: 'kata pencarian', exact: true });
  const picks = (page: Page) => page.getByRole('button', { name: /^pake foto / });

  async function openSearch(page: Page, text = 'rendang') {
    await openSetup(page);
    await openNewDeck(page);
    await newCard(page).fill(text);
    await button(page, 'cari foto').click();
    await expect(query(page)).toBeFocused();
  }

  async function find(page: Page) {
    await openSearch(page);
    await button(page, 'cari').click();
    await expect(picks(page)).toHaveCount(3);
  }

  async function expectCredit(part: Locator) {
    await expect(part.getByText(CREDIT, { exact: true })).toBeVisible();
    const link = part.getByRole('link', { name: 'Rendang Padang', exact: true });
    await expect(link).toHaveAttribute('href', FILE_PAGE);
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('target', '_blank');
    const license = part.getByRole('link', { name: 'CC BY-SA 4.0', exact: true });
    await expect(license).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0');
    await expect(license).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(license).toHaveAttribute('target', '_blank');
  }

  /** Holds the download until the returned function is called. */
  function holdDownload(wiki: Wiki): () => void {
    const { download } = wiki;
    let go = () => {};
    const released = new Promise<void>((resolve) => (go = resolve));
    wiki.download = async (route) => {
      await released;
      await download(route);
    };
    return go;
  }

  wikiTest('goes onto a card with its credit', async ({ page, wiki }) => {
    await page.addInitScript(() => {
      window.alert = () => void Reflect.set(window, 'alerted', true);
    });
    await openSearch(page);
    await expect(query(page)).toHaveValue('rendang');
    await expect(page.getByText('kata yang lu cari dikirim ke sana.')).toBeVisible();
    expect(wiki.asked).toEqual([]);

    await button(page, 'cari').click();
    await expect(picks(page)).toHaveText(['Rendang', 'Rendang ayam', 'Padang cuisine']);
    await expect(button(page, 'cari')).toBeFocused();
    expect(wiki.asked.map(({ host }) => host).filter((host) => !IMAGE_HOSTS.includes(host))).toEqual([
      'id.wikipedia.org',
      'commons.wikimedia.org',
      'en.wikipedia.org',
      'commons.wikimedia.org',
    ]);
    await expectDrawn(picks(page).first().locator('img'));
    await expect(picks(page).first().locator('img')).toHaveAttribute('alt', '');

    await button(page, 'pake foto Rendang').click();
    await expect(query(page)).toHaveCount(0);
    await expect(button(page, 'cari foto')).toBeFocused();
    await expectDrawn(draftForm(page).locator('img'));
    await expectCredit(draftForm(page));
    const downloads = wiki.asked.filter(({ pathname }) => pathname.includes(LARGE));
    expect(downloads.map(({ host }) => host)).toEqual(['thumb.wikimedia.org']);
    await expect(draftForm(page).getByRole('link')).toHaveCount(2);
    for (const link of await draftForm(page).getByRole('link').all()) {
      const { width, height } = await boxOf(link);
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }

    await button(page, 'tambah').click();
    await expect(cardCount(page, 1)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Rendang Padang' })).toHaveCount(0);
    await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
    expect(await onlyPicture(page)).toMatchObject({
      type: 'image/jpeg',
      width: 1280,
      height: 640,
      credit: {
        title: 'Rendang Padang',
        author: 'Nama Studio',
        license: 'CC BY-SA 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
        source: FILE_PAGE,
      },
    });

    await reload(page);
    expect(await page.content()).not.toContain('Rendang Padang');
    await button(page, `ubah ${TODAY}`).click();
    await expect(cardCount(page, 1)).toBeVisible();
    expect(await page.content()).not.toContain('Rendang Padang');
    await button(page, 'intip').click();
    await expectDrawn(row(page, 'rendang').locator('img'));
    await expectCredit(row(page, 'rendang'));
    await button(page, 'ubah kartu rendang').click();
    await expectCredit(rowForm(page));
    expect(await page.evaluate(() => Reflect.get(window, 'alerted'))).toBeUndefined();
  });

  wikiTest('goes with its credit as soon as another is picked', async ({ page }) => {
    await find(page);
    await button(page, 'pake foto Rendang').click();
    await expectCredit(draftForm(page));
    await expectDrawn(draftForm(page).locator('img'));
    // The next picture is stored, but reading it takes for ever.
    await page.evaluate(() => {
      const { get } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.get = function (key) {
        return this.name === 'media' ? (new Promise(() => {}) as never) : get.call(this, key);
      };
    });
    await pick(page, draftForm(page), await jpeg());
    await expect(inside(draftForm(page), 'foto dari galeri')).toBeEnabled();
    await expect(page.getByText(CREDIT, { exact: true })).toHaveCount(0);
    await expect(draftForm(page).locator('img')).toHaveCount(0);
  });

  wikiTest('is searched for with Enter, without touching the card', async ({ page, wiki }) => {
    await openSearch(page);
    await query(page).fill('sate');
    await query(page).press('Enter');
    await expect(picks(page)).toHaveCount(3);
    await expect(query(page)).toBeFocused();
    await expect(newCard(page)).toHaveValue('rendang');
    await expect(cardCount(page, 0)).toBeVisible();
    const searches = wiki.asked.filter(({ host }) => host.endsWith('.wikipedia.org'));
    expect(searches.map(({ host, searchParams }) => [host, searchParams.get('gsrsearch')])).toEqual([
      ['id.wikipedia.org', 'sate'],
      ['en.wikipedia.org', 'sate'],
    ]);
  });

  wikiTest('goes onto a card that is being changed', async ({ page, wiki }) => {
    const id = await makePictured(page, 'rendang');
    await openForm(page, 'rendang');
    await inside(rowForm(page), 'cari foto').click();
    await expect(query(page)).toHaveValue('rendang');
    await button(page, 'cari').click();
    const release = holdDownload(wiki);
    await button(page, 'pake foto Rendang').click();
    for (const name of ['simpen', 'selesai', 'balik']) await expect(button(page, name)).toBeDisabled();
    release();
    await expectCredit(rowForm(page));
    await button(page, 'simpen').click();
    await expectCredit(row(page, 'rendang'));
    await expect.poll(() => storedIds(page)).toHaveLength(1);
    expect(await storedIds(page)).not.toContain(id);
  });

  wikiTest('holds the card back while it is being fetched, and not while it is searched for', async ({ page, wiki }) => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.route('https://id.wikipedia.org/**', async (route) => {
      await answered;
      await route.fallback();
    });
    await openSearch(page);
    await button(page, 'cari').click();
    const loading = page.getByRole('status').filter({ hasText: 'lagi nyari' });
    await expect(loading).toBeFocused();
    await expect(button(page, 'cari')).toBeDisabled();
    for (const name of ['tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
    answer();
    await expect(picks(page)).toHaveCount(3);
    await expect(loading).toHaveCount(0);

    const release = holdDownload(wiki);
    await button(page, 'pake foto Rendang').click();
    await expect(page.getByRole('status').filter({ hasText: 'lagi nyiapin foto' })).toBeFocused();
    for (const name of ['tambah', 'selesai', 'balik', 'cari']) await expect(button(page, name)).toBeDisabled();
    release();
    await expectCredit(draftForm(page));
    for (const name of ['tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
  });

  wikiTest('tutup pencarian closes the search', async ({ page, wiki }) => {
    await openSearch(page);
    await button(page, 'tutup pencarian').click();
    await expect(query(page)).toHaveCount(0);
    await expect(button(page, 'cari foto')).toBeFocused();
    expect(wiki.asked).toEqual([]);
  });

  wikiTest('the search closes with the card it was for', async ({ page }) => {
    await find(page);
    await button(page, 'tambah').click();
    await expect(cardCount(page, 1)).toBeVisible();
    await expect(query(page)).toHaveCount(0);
    await expect(picks(page)).toHaveCount(0);
    await expect(newCard(page)).toBeFocused();
  });

  wikiTest('says so when there is none', async ({ page, wiki }) => {
    wiki.search = 'nothing';
    await openSearch(page);
    await button(page, 'cari').click();
    await expect(page.getByText('gak nemu foto yang bebas dipake. coba kata lain.')).toBeVisible();
    await expect(picks(page)).toHaveCount(0);
  });

  wikiTest('says so when too much was asked', async ({ page, wiki, errors }) => {
    wiki.search = 'limit';
    await openSearch(page);
    await button(page, 'cari').click();
    await expect(page.getByRole('alert')).toHaveText('kebanyakan nyari. tunggu semenit, terus coba lagi.');
    // The browser writes a refused request to the console by itself.
    await expect.poll(() => errors).toEqual([expect.stringContaining('429')]);
    errors.length = 0;
  });

  wikiTest('is not waited for when the search gets no answer', async ({ page, wiki }) => {
    wiki.search = 'silent';
    await openSearch(page);
    await button(page, 'cari').click();
    await expect(page.getByText('lagi nyari', { exact: true })).toBeVisible();
    await expect.poll(() => wiki.asked.length).toBe(1);
    await page.clock.runFor(9_900);
    await expect(button(page, 'cari')).toBeDisabled();
    await page.clock.runFor(200);
    await expect(page.getByRole('alert')).toHaveText(FAILED);
    await expect(button(page, 'cari')).toBeEnabled();

    wiki.search = 'found';
    await button(page, 'cari').click();
    await expect(picks(page)).toHaveCount(3);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  wikiTest('is not asked for while offline', async ({ page, context, wiki }) => {
    await openSearch(page);
    await context.setOffline(true);
    await button(page, 'cari').click();
    await expect(page.getByRole('alert')).toHaveText('lagi offline. cari foto butuh internet.');
    expect(wiki.asked).toEqual([]);
  });

  wikiTest('one that cannot be fetched says so and leaves the card as text', async ({ page, wiki }) => {
    await find(page);
    wiki.download = (route) => route.fulfill({ headers: withCors('text/html'), body: 'maaf' });
    await button(page, 'pake foto Rendang').click();
    await expect(draftForm(page).getByRole('alert')).toHaveText(FAILED);
    await expect(query(page)).toHaveCount(0);
    await expect(button(page, 'cari foto')).toBeFocused();
    await expectNoneStored(page);
    await button(page, 'tambah').click();
    await expect(cardCount(page, 1)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  wikiTest('one that takes too long is given up', async ({ page, wiki }) => {
    await find(page);
    const release = holdDownload(wiki);
    await button(page, 'pake foto Rendang').click();
    await expect(button(page, 'selesai')).toBeDisabled();
    await page.clock.runFor(29_000);
    await expect(button(page, 'selesai')).toBeDisabled();
    await page.clock.runFor(1_100);
    await expect(draftForm(page).getByRole('alert')).toHaveText(FAILED);
    for (const name of ['tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
    release();
    await expectNoneStored(page);
  });

  wikiTest('can be fetched by a browser without AbortSignal.timeout', async ({ page }) => {
    await find(page);
    // Only now, since the clock of the test puts in one of its own.
    await page.evaluate(() => void Reflect.deleteProperty(AbortSignal, 'timeout'));
    expect(await page.evaluate(() => 'timeout' in AbortSignal)).toBe(false);
    await button(page, 'pake foto Rendang').click();
    await expectCredit(draftForm(page));
    for (const name of ['tambah', 'selesai', 'balik']) await expect(button(page, name)).toBeEnabled();
  });

  wikiTest('one that is no picture after all says so', async ({ page, wiki }) => {
    await find(page);
    wiki.download = (route) => route.fulfill({ headers: withCors('image/jpeg'), body: 'bukan foto' });
    await button(page, 'pake foto Rendang').click();
    await expect(draftForm(page).getByRole('alert')).toHaveText(UNREADABLE);
    await expect(query(page)).toHaveCount(0);
    await expectNoneStored(page);
  });

  wikiTest('one whose thumbnail does not load is left out', async ({ page }) => {
    await page.route('https://upload.wikimedia.org/**/330px-Rendang_ayam.jpg', (route) =>
      route.fulfill({ headers: withCors('image/jpeg'), body: 'bukan foto' }),
    );
    await openSearch(page);
    await button(page, 'cari').click();
    await expect(picks(page)).toHaveText(['Rendang', 'Padang cuisine']);
  });

  wikiTest.describe('on the recap', () => {
    // From the editor on a new deck and back to it: a card with a picture that was found.
    async function addFound(page: Page, text: string, title: string) {
      await newCard(page).fill(text);
      await button(page, 'cari foto').click();
      await button(page, 'cari').click();
      await button(page, `pake foto ${title}`).click();
      await expect(draftForm(page).getByRole('link')).toHaveCount(2);
      await button(page, 'tambah').click();
      await expect(draftForm(page).getByRole('link')).toHaveCount(0);
    }
    const credits = (page: Page) => page.getByRole('list', { name: 'kredit foto', exact: true });

    wikiTest('only a picture that came up is credited', async ({ page }) => {
      await openSetup(page);
      await openNewDeck(page);
      const titles: Record<string, string> = { satu: 'Rendang Padang', dua: 'Rendang ayam' };
      const licenses: Record<string, string> = { satu: 'CC BY-SA 4.0', dua: 'CC0' };
      await addFound(page, 'satu', 'Rendang');
      await addFound(page, 'dua', 'Rendang ayam');
      await button(page, 'selesai').click();
      const first = await playFirst(page);
      await expectSideBySide(page);
      await answer(page);
      await expectPhase(page, 'jeda');
      const second = first === 'satu' ? 'dua' : 'satu';
      await button(page, 'udahan').click();
      await expectTotals(page, 1, 0, 0);

      await expect(page.getByRole('heading', { name: 'kredit foto', exact: true })).toBeVisible();
      await expect(credits(page).getByRole('listitem')).toHaveCount(1);
      await expect(credits(page).getByRole('link')).toHaveText([titles[first], licenses[first]]);
      expect(await page.content()).not.toContain(titles[second]);
      if (first === 'satu') await expectCredit(credits(page));
      const [cards, section] = [await boxOf(page.getByText(first, { exact: true })), await boxOf(credits(page))];
      expect(section.y).toBeGreaterThan(cards.y + cards.height);
      for (const link of await credits(page).getByRole('link').all()) {
        const { width, height } = await boxOf(link);
        expect(width).toBeGreaterThanOrEqual(44);
        expect(height).toBeGreaterThanOrEqual(44);
      }

      // The next session starts without them.
      await goOn(page, 'main lagi');
      await expectPhase(page, 'siap');
      await goOn(page, 'udahan');
      await expectTotals(page, 0, 0, 0);
      await expect(credits(page)).toHaveCount(0);
    });

    wikiTest('the picture that was on screen when the session ended is credited', async ({ page }) => {
      await openSetup(page);
      await openNewDeck(page);
      await addFound(page, 'satu', 'Rendang');
      await button(page, 'selesai').click();
      await playFirst(page);
      await expectSideBySide(page);
      await button(page, 'udahan').click();
      await expectTotals(page, 0, 0, 0);
      await expectCredit(credits(page));
      await expect(credits(page).getByRole('listitem')).toHaveCount(1);
    });

    wikiTest('the same picture on two cards is credited once', async ({ page }) => {
      await openSetup(page);
      await openNewDeck(page);
      await addFound(page, 'satu', 'Rendang');
      await addFound(page, 'dua', 'Rendang');
      await button(page, 'selesai').click();
      await playFirst(page);
      await answer(page);
      await passCover(page);
      await answer(page);
      await expectTotals(page, 2, 0, 0);
      await expectCredit(credits(page));
      await expect(credits(page).getByRole('listitem')).toHaveCount(1);
    });
  });
});
