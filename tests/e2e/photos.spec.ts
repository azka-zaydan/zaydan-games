import { type Locator, type Page, expect } from '@playwright/test';
import sharp from 'sharp';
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
}

const cardField = (page: Page) => page.getByRole('textbox', { name: 'isi kartu', exact: true });
const draftForm = (page: Page) => page.locator('form').filter({ has: newCard(page) });
const rowForm = (page: Page) => page.locator('form').filter({ has: cardField(page) });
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
      new Promise<{ id: string; type: string; width: number; height: number; bytes: number[] }[]>((resolve, reject) => {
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
