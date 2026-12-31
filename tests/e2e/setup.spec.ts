import { type BrowserContext, type Locator, type Page, expect } from '@playwright/test';
import { PRESETS } from '../../src/presets';
import {
  FRAMES,
  addPlayers,
  answerSwitch,
  button,
  card,
  expectPhase,
  goOn,
  holdStore,
  makeDeck,
  namedSwitch,
  newCard,
  openNewDeck,
  openSettings,
  openSetup,
  passCountdown,
  pickAndStart,
  settle,
  stage,
  stored,
  tapReady,
  test,
  turnTime,
} from './play-support';

const DEFAULTS = '60 detik · tilt normal';
const NO_TIMER_NO_SOUND = 'tanpa timer · tilt normal · suara mati';

const summary = (page: Page) => page.locator('summary');
const deck = (page: Page, name: RegExp) => page.getByRole('checkbox', { name });
const tickedDecks = (page: Page) =>
  page.getByRole('list', { name: 'deck bawaan' }).getByRole('checkbox', { checked: true });

function store(page: Page, entries: Record<string, unknown>): Promise<void> {
  return page.evaluate(
    (values) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open('zaydan-games');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const writing = db.transaction('kv', 'readwrite');
          for (const [key, value] of Object.entries(values)) writing.objectStore('kv').put(value, key);
          writing.onerror = () => reject(writing.error);
          writing.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    entries,
  );
}

test('choices survive a reload', async ({ page }) => {
  await page.goto('/jidatan/');
  await deck(page, /Jajan Mulu/).check();
  await deck(page, /Jalanan/).check();
  await openSettings(page);
  await page.getByRole('radio', { name: 'tanpa timer' }).check();
  await page.getByRole('checkbox', { name: 'suara' }).uncheck();
  await expect(summary(page)).toContainText(NO_TIMER_NO_SOUND);
  await expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject({ secondsPerCard: null, sound: false });
  await expect.poll(() => stored(page, 'jidatan.decks')).toHaveLength(2);

  await page.reload();
  await expect(summary(page)).toContainText(NO_TIMER_NO_SOUND);
  await expect(tickedDecks(page)).toHaveCount(2);
  await expect(deck(page, /Jajan Mulu/)).toBeChecked();
  await expect(deck(page, /Jalanan/)).toBeChecked();
});

test('no timer, no bar', async ({ page }) => {
  await openSetup(page);
  await openSettings(page);
  await page.getByRole('radio', { name: 'tanpa timer' }).check();
  await pickAndStart(page);
  await stage(page).click();
  const shown = await passCountdown(page);
  await expect(page.locator('[data-timer]')).toHaveCount(0);
  await page.clock.runFor(120_000);
  await expectPhase(page, 'kartu');
  await expect(card(page)).toHaveText(shown);
});

test('liat jawaban dulu is off until it is switched on, and is remembered', async ({ page }) => {
  await page.goto('/jidatan/');
  await expect(summary(page)).toContainText(DEFAULTS);
  await expect(summary(page)).not.toContainText('liat jawaban');
  await openSettings(page);
  await expect(answerSwitch(page)).not.toBeChecked();
  await answerSwitch(page).check();
  await expect(summary(page)).toContainText('60 detik · liat jawaban · tilt normal');
  await expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject({ jawaban: true });

  await page.reload();
  await expect(summary(page)).toContainText('60 detik · liat jawaban · tilt normal');
  await openSettings(page);
  await expect(answerSwitch(page)).toBeChecked();
});

test('waktu per giliran is bebas until it is chosen, and is remembered', async ({ page }) => {
  await page.goto('/jidatan/');
  await openSettings(page);
  await expect(turnTime(page, 'bebas')).toBeChecked();
  await expect(summary(page)).not.toContainText('giliran');
  await turnTime(page, '60 detik').check();
  await expect(summary(page)).toContainText('60 detik · giliran 60 detik · tilt normal');
  await expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject({ turnSeconds: 60, secondsPerCard: 60 });

  await page.reload();
  await expect(summary(page)).toContainText('60 detik · giliran 60 detik · tilt normal');
  await openSettings(page);
  await expect(turnTime(page, '60 detik')).toBeChecked();
});

test('waktu per giliran says that names set it aside', async ({ page }) => {
  await page.goto('/jidatan/');
  await openSettings(page);
  await turnTime(page, '60 detik').check();
  const group = page.getByRole('group', { name: 'waktu per giliran', exact: true });
  const help = 'yang kehitung cuma waktu pas kartunya keliatan. kalo abis, HP dioper ke yang lain.';
  const withNames =
    'kalo pake nama, satu giliran selalu sepanjang waktu per kartu. lewat ganti kartu, tapi waktunya jalan terus.';
  await expect(group).toHaveAccessibleDescription(help);
  await expect(page.getByText(withNames, { exact: true })).toHaveCount(0);

  await namedSwitch(page).check();
  await expect(page.getByText(withNames, { exact: true })).toBeVisible();
  await expect(group).toHaveAccessibleDescription(`${help} ${withNames}`);
  await expect(summary(page)).toContainText('60 detik · pake nama · tilt normal');
  await expect(summary(page)).not.toContainText('giliran');
});

test('tilt off says so', async ({ page }) => {
  await openSetup(page);
  await openSettings(page);
  await page.getByRole('radio', { name: 'mati', exact: true }).check();
  await pickAndStart(page);
  // A sensor that works: without the setting the hint would be about tilting.
  await page.evaluate(() =>
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 90, gamma: 0 })),
  );
  await page.clock.runFor(FRAMES);
  await expect(page.getByText('↓ atau spasi: benar · ↑: lewat · esc: udahan')).toBeVisible();
  await expect(page.getByText(/nunduk/)).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('the how-to follows the tilt settings', async ({ page }) => {
    const nunduk = page.getByText('nunduk buat benar, dongak buat lewat. bisa juga pake tombol.');
    const dongak = page.getByText('dongak buat benar, nunduk buat lewat. bisa juga pake tombol.');
    await page.goto('/jidatan/');
    await expect(nunduk).toBeVisible();
    await expect(dongak).toHaveCount(0);
    await openSettings(page);
    await page.getByRole('radio', { name: 'dongak = benar' }).check();
    await expect(dongak).toBeVisible();
    await expect(nunduk).toHaveCount(0);
    await page.getByRole('radio', { name: 'mati', exact: true }).check();
    await expect(page.getByText('jawab pake tombol benar sama lewat, atau keyboard.')).toBeVisible();
    await expect(dongak).toHaveCount(0);
    await expect(nunduk).toHaveCount(0);
  });

  test('getar is offered', async ({ page }) => {
    await page.goto('/jidatan/');
    await openSettings(page);
    await expect(page.getByRole('checkbox', { name: 'getar', exact: true })).toBeChecked();
  });
});

test.describe('with only a mouse', () => {
  test('the how-to is about the screen and the keys, whatever the tilt settings are', async ({ page }) => {
    const steps = page.getByRole('main').locator('ol').getByRole('listitem');
    const onScreen = [
      'yang nebak belakangin layar, temen-temen ngadep ke layar.',
      'temen kasih clue atau peragain, yang nebak jawab.',
      'temen yang megang keyboard: ↓ buat benar, ↑ buat lewat.',
    ];
    await page.goto('/jidatan/');
    await expect(steps).toHaveText(onScreen);
    // The spaces do not break, so no arrow is left alone at the end of a line.
    expect(await steps.last().textContent()).toMatch(/↓\u00a0buat benar, ↑\u00a0buat lewat/);
    await openSettings(page);
    await page.getByRole('radio', { name: 'dongak = benar' }).check();
    await expect(steps).toHaveText(onScreen);
    await page.getByRole('radio', { name: 'mati', exact: true }).check();
    await expect(steps).toHaveText(onScreen);
  });

  test('getar is not offered', async ({ page }) => {
    await page.goto('/jidatan/');
    // The browser has the call all the same.
    expect(await page.evaluate(() => typeof navigator.vibrate)).toBe('function');
    await openSettings(page);
    await expect(page.getByRole('checkbox', { name: 'suara', exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'getar', exact: true })).toHaveCount(0);
  });
});

test('a switch is not a group of its own', async ({ page }) => {
  await page.goto('/jidatan/');
  await openSettings(page);
  await expect(page.locator('details').getByRole('group')).toHaveCount(4); // the choices
  await expect(answerSwitch(page)).toHaveAccessibleDescription(
    'abis ketebak atau waktu abis, kartunya ditampilin dulu. lanjutnya tap layar.',
  );
});

// What each line on the screen starts with.
const lineStarts = (target: Locator) =>
  target.evaluate((node) => {
    const starts: string[] = [];
    let top = -Infinity;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const range = document.createRange();
      for (let i = 0; i < (text.textContent ?? '').length; i++) {
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        const box = range.getBoundingClientRect();
        if (box.width === 0 || box.top < top + 5) continue;
        top = box.top;
        starts.push(range.toString());
      }
    }
    return starts;
  });

test('a line of the settings in short never starts with a dot', async ({ page }) => {
  await page.goto('/jidatan/');
  await openSettings(page);
  await answerSwitch(page).check();
  await turnTime(page, '60 detik').check();
  await page.getByRole('checkbox', { name: 'suara' }).uncheck();
  await expect(summary(page)).toContainText('60 detik · giliran 60 detik · liat jawaban · tilt normal · suara mati');
  for (const width of [320, 340, 360, 375, 390, 412]) {
    await page.setViewportSize({ width, height: 800 });
    const starts = await lineStarts(summary(page));
    expect(starts.length).toBeGreaterThan(2); // the title, and a text of two lines at least
    expect(starts, `at ${width}`).not.toContain('·');
  }
});

test('the hub leads to its only game once, also after a session', async ({ page }) => {
  await page.goto('/jidatan/');
  await expect(button(page, 'mulai')).toBeVisible();
  expect(await stored(page, 'hub.lastGame')).toBeUndefined();
  await pickAndStart(page);
  await expect.poll(() => stored(page, 'hub.lastGame')).toBe('jidatan');
  await page.goto('/');
  await expect(page.locator('a[href="/jidatan/"]')).toHaveCount(1);
  await expect(page.locator('astro-island')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^lanjut main/ })).toHaveCount(0);
});

test('storage that refuses', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new DOMException('refused', 'SecurityError');
      },
    });
  });
  await openSetup(page);
  await expect(summary(page)).toContainText(DEFAULTS);
  await expect(tickedDecks(page)).toHaveCount(0);
  await pickAndStart(page);
  await stage(page).click();
  await passCountdown(page);
});

test.describe('a setting that storage refused', () => {
  // From now until `allowSettings`, storage takes everything but the settings.
  async function refuseSettings(page: Page) {
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === 'jidatan.settings' && !Reflect.get(window, 'allowed')) {
          Reflect.set(window, 'refused', true);
          throw new DOMException('no room', 'QuotaExceededError');
        }
        return put.call(this, value, key);
      };
    });
  }

  async function expectRefused(page: Page) {
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'refused'))).toBe(true);
    expect(await stored(page, 'jidatan.settings')).toBeUndefined();
  }

  const allowSettings = (page: Page) => page.evaluate(() => void Reflect.set(window, 'allowed', true));

  async function refuseAnswerSwitch(page: Page) {
    await refuseSettings(page);
    await openSettings(page);
    await answerSwitch(page).check();
    await expectRefused(page);
  }

  const expectStored = (page: Page, settings: Record<string, unknown>) =>
    expect.poll(() => stored(page, 'jidatan.settings')).toMatchObject(settings);

  test('is stored with the next pick', async ({ page }) => {
    await openSetup(page);
    await refuseAnswerSwitch(page);
    await allowSettings(page);
    await deck(page, /Jajan Mulu/).check();
    await expectStored(page, { jawaban: true });
    await page.reload();
    await openSettings(page);
    await expect(answerSwitch(page)).toBeChecked();
  });

  test('is stored with the next deck', async ({ page }) => {
    await openSetup(page);
    await refuseAnswerSwitch(page);
    await openNewDeck(page);
    await allowSettings(page);
    await newCard(page).fill('satu');
    await newCard(page).press('Enter');
    await expectStored(page, { jawaban: true });
  });

  test('is stored when a deck is deleted', async ({ page }) => {
    await openSetup(page);
    await makeDeck(page, ['satu']);
    await goOn(page, 'selesai');
    // Not picked, so that deleting it changes no pick.
    await settle(page);
    await deck(page, /^deck 1 Jan 2026/).uncheck();
    await refuseAnswerSwitch(page);
    await goOn(page, 'ubah deck 1 Jan 2026');
    await goOn(page, 'hapus deck');
    await allowSettings(page);
    await goOn(page, 'hapus');
    await expectStored(page, { jawaban: true });
  });

  test('is stored when the players change', async ({ page }) => {
    await openSetup(page);
    await refuseSettings(page);
    await openSettings(page);
    await namedSwitch(page).check();
    await expectRefused(page);
    await goOn(page, 'lanjut');
    await allowSettings(page);
    await addPlayers(page, ['Ani']);
    await expectStored(page, { named: true });
  });
});

test('storage that is missing', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'indexedDB'));
  await openSetup(page);
  expect(await page.evaluate(() => 'indexedDB' in window)).toBe(false);
  await expect(summary(page)).toContainText(DEFAULTS);
  await openNewDeck(page);
  await newCard(page).fill('satu');
  await newCard(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('gagal nyimpen di perangkat ini. coba tutup tab lain, atau cek ruang penyimpanan lu.');
  await button(page, 'selesai').click();
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await tapReady(page);
  expect(await passCountdown(page)).toBe('satu');
});

test('storage that never answers', async ({ page }) => {
  await page.addInitScript(() => {
    // A real request by its prototype: the storage library throws at once on anything else.
    IDBFactory.prototype.open = () =>
      Object.create(IDBRequest.prototype, {
        addEventListener: { value: () => {} },
        removeEventListener: { value: () => {} },
      });
  });
  await page.goto('/jidatan/');
  await expect(summary(page)).toContainText(DEFAULTS, { timeout: 2000 });
  await expect(tickedDecks(page)).toHaveCount(0);
  await pickAndStart(page);
});

test.describe('storage that answers late', () => {
  const settings = { secondsPerCard: null, sound: false };

  // The setup with its defaults, while what is stored waits for the release.
  async function openWithLateStorage(page: Page, context: BrowserContext) {
    await page.goto('/jidatan/');
    await expect(button(page, 'mulai')).toBeVisible();
    await store(page, { 'jidatan.settings': settings, 'jidatan.decks': ['preset:jajan-mulu'] });
    const release = await holdStore(context, 'kv');
    await page.reload();
    await expect(summary(page)).toContainText(DEFAULTS);
    await expect(tickedDecks(page)).toHaveCount(0);
    return release;
  }

  test('still brings back the settings and picks', async ({ page, context }) => {
    const release = await openWithLateStorage(page, context);
    await release();
    await expect(summary(page)).toContainText(NO_TIMER_NO_SOUND);
    await expect(tickedDecks(page)).toHaveCount(1);
    await expect(deck(page, /Jajan Mulu/)).toBeChecked();
    // As they were put there: showing them has not written them again.
    expect(await stored(page, 'jidatan.settings')).toEqual(settings);
    expect(await stored(page, 'jidatan.decks')).toEqual(['preset:jajan-mulu']);
  });

  test('leaves newer picks alone', async ({ page, context }) => {
    const release = await openWithLateStorage(page, context);
    await deck(page, /Jalanan/).check();
    await release();
    // The settings, which nobody touched, tell that the stored values are in.
    await expect(summary(page)).toContainText(NO_TIMER_NO_SOUND);
    await expect.poll(() => stored(page, 'jidatan.decks')).toEqual(['preset:jalanan']);
    await expect(tickedDecks(page)).toHaveCount(1);
    await expect(deck(page, /Jalanan/)).toBeChecked();
    expect(await stored(page, 'jidatan.settings')).toEqual(settings);
  });
});

test('junk in storage', async ({ page }) => {
  await page.goto('/jidatan/');
  await expect(button(page, 'mulai')).toBeVisible();
  await store(page, { 'jidatan.settings': { secondsPerCard: 'x' }, 'jidatan.decks': [1, 'nope'] });
  await page.reload();
  await expect(summary(page)).toContainText(DEFAULTS);
  await expect(tickedDecks(page)).toHaveCount(0);
  await expect(button(page, 'mulai')).toBeDisabled();
});

test('settings from before load cleanly', async ({ page }) => {
  await page.goto('/jidatan/');
  await expect(button(page, 'mulai')).toBeVisible();
  await store(page, { 'jidatan.settings': { nonstop: true, secondsPerCard: 30 } });
  await page.reload();
  await expect(summary(page)).toContainText('30 detik · tilt normal');
  await openSettings(page);
  await expect(answerSwitch(page)).not.toBeChecked();
});

const deckRows = (page: Page) => page.getByRole('list', { name: 'deck bawaan' }).getByRole('listitem');

test('every deck shows a few of its cards', async ({ page }) => {
  await page.goto('/jidatan/');
  await expect(deckRows(page)).toHaveCount(9);
  for (const preset of PRESETS) {
    const sample = deckRows(page).filter({ hasText: preset.name }).locator('[data-sample]');
    await expect(sample).toHaveCount(1);
    // The space before each dot does not break, so no line starts with a dot.
    const shown = (await sample.innerText()).split('\u00a0· ');
    expect(shown.pop()).toBe('dll.');
    expect(shown.length).toBeGreaterThanOrEqual(2);
    expect(shown.length).toBeLessThanOrEqual(5);
    const texts = preset.cards.map((card) => card.text);
    for (const text of shown) expect(texts).toContain(text);
  }
});

test('a deck is named without its cards, which describe it', async ({ page }) => {
  await page.goto('/jidatan/');
  const jajan = deck(page, /^Jajan Mulu/);
  await expect(jajan).toHaveAccessibleName(/^Jajan Mulu \d+ kartu \S+$/);
  await expect(jajan).toHaveAccessibleDescription(/dll\.$/);
});

test('a click on the cards ticks the deck', async ({ page }) => {
  const jajan = PRESETS.find((preset) => preset.name === 'Jajan Mulu');
  await page.goto('/jidatan/');
  await deckRows(page).filter({ hasText: 'Jajan Mulu' }).locator('[data-sample]').click();
  await expect(deck(page, /Jajan Mulu/)).toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: 'deck' })).toHaveText(`1 deck · ${jajan?.cards.length} kartu`);
});

test('the list fits a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/jidatan/');
  const samples = page.locator('[data-sample]');
  await expect(samples).toHaveCount(9);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  for (const sample of await samples.all()) {
    const box = await sample.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(320);
  }
});
