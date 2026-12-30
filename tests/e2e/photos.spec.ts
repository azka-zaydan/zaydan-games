import { type BrowserContext, type Locator, type Page, type Route, expect } from '@playwright/test';
import sharp from 'sharp';
import commons from '../../src/core/media/fixtures/commons.json' with { type: 'json' };
import searchEn from '../../src/core/media/fixtures/search-en.json' with { type: 'json' };
import searchId from '../../src/core/media/fixtures/search-id.json' with { type: 'json' };
import { DB_NAME, STORES } from '../../src/data/db';
import { button, cardCount, deckBox, makeDeck, newCard, openNewDeck, openSetup, test } from './play-support';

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
    ['tutup', (page) => button(page, 'tutup').click()],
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
    await button(page, 'hapus kartu kucing').click();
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
    await button(page, 'hapus kartu kucing').click();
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
  expect(await page.content()).not.toMatch(/<img|blob:/);
  await button(page, 'intip').click();
  await expectDrawn(row(page, 'kucing').locator('img'));
  await button(page, 'tutup').click();
  expect(await page.content()).not.toMatch(/<img|blob:/);
  await button(page, 'selesai').click();
  await expect(deckBox(page, TODAY)).toBeVisible();
  expect(await page.content()).not.toMatch(/<img|blob:/);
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
    await openNewDeck(page);
    const release = await holdEncoding(page);
    await pick(page, draftForm(page), await jpeg());
    await expect(busy(page)).toBeVisible();
    await button(page, 'hapus deck').click();
    await button(page, 'hapus').click();
    await expect(button(page, 'bikin deck')).toBeVisible();
    await release();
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
});

const LARGE = '/960px-'; // in the address of the picture that is downloaded, and not in that of a thumbnail

/** What stands in for Wikipedia. The answers can be changed during a test. */
interface Wiki {
  asked: string[]; // the hosts of the requests so far, in order
  search: 'found' | 'nothing' | 'limit';
  download: (route: Route) => Promise<void>;
}

const withCors = (contentType: string) => ({ 'access-control-allow-origin': '*', 'content-type': contentType });

async function answerWiki(context: BrowserContext, home: string, wiki: Wiki, strays: string[]) {
  const thumbnail = (await jpeg()).buffer;
  const reply = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, headers: withCors('application/json'), body: JSON.stringify(body) });
  const search = (route: Route, found: unknown) => {
    if (wiki.search === 'limit') return route.fulfill({ status: 429, headers: withCors('text/plain'), body: 'slow down' });
    return reply(route, wiki.search === 'found' ? found : { batchcomplete: true });
  };
  await context.route(
    (url) => url.protocol.startsWith('http') && url.origin !== home,
    (route) => {
      const { host, pathname } = new URL(route.request().url());
      wiki.asked.push(host);
      switch (host) {
        case 'id.wikipedia.org':
          return search(route, searchId);
        case 'en.wikipedia.org':
          return search(route, searchEn);
        case 'commons.wikimedia.org':
          return reply(route, commons);
        case 'upload.wikimedia.org':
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
  const CREDIT = '"Rendang Padang" oleh Nama, CC BY-SA 4.0, via Wikimedia Commons';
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
    expect(wiki.asked.filter((host) => host !== 'upload.wikimedia.org')).toEqual([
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
    const link = await draftForm(page).getByRole('link').boundingBox();
    expect(link?.width).toBeGreaterThanOrEqual(44);
    expect(link?.height).toBeGreaterThanOrEqual(44);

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
        author: 'Nama',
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

  wikiTest('is searched for with Enter, without touching the card', async ({ page, wiki }) => {
    await openSearch(page);
    await query(page).fill('sate');
    await query(page).press('Enter');
    await expect(picks(page)).toHaveCount(3);
    await expect(query(page)).toBeFocused();
    await expect(newCard(page)).toHaveValue('rendang');
    await expect(cardCount(page, 0)).toBeVisible();
    expect(wiki.asked[0]).toBe('id.wikipedia.org');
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

  wikiTest('batal closes the search', async ({ page, wiki }) => {
    await openSearch(page);
    await button(page, 'batal').click();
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
});
