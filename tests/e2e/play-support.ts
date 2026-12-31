import { type BrowserContext, type Locator, type Page, expect, test as base } from '@playwright/test';
import sharp from 'sharp';
import { toBase64Url } from '../../src/core/share/base64url';
import { linkFragment, packLink } from '../../src/core/share/link';
import { encodeShared, type SharedDeck } from '../../src/core/share/shared';

const OUTSIDE = /(^|\.)((klipy|giphy)\.com|(wikipedia|wikimedia)\.org)$/;

/** Reports what the policy of the page refuses, without the path of an address, which can hold a key. */
function reportViolations() {
  const originOf = (blocked: string) => (URL.canParse(blocked) ? new URL(blocked).origin : blocked);
  window.addEventListener(
    'securitypolicyviolation',
    ({ effectiveDirective, blockedURI }) =>
      Reflect.get(window, 'reportViolation')(`${location.pathname}: ${effectiveDirective} ${originOf(blockedURI)}`),
    true,
  );
}

/** Counts the transactions of the page that write and have not ended. */
function countWrites() {
  let open = 0;
  Reflect.set(window, 'openWrites', () => open);
  const { transaction } = IDBDatabase.prototype;
  IDBDatabase.prototype.transaction = function (...args) {
    const made = transaction.apply(this, args);
    if (made.mode === 'readwrite') {
      open += 1;
      for (const end of ['complete', 'abort']) made.addEventListener(end, () => (open -= 1));
    }
    return made;
  };
}

const LATE_MS = 1000; // how long a page that answers nothing is waited for

/** Gives each open page one more turn, so that what it has already noticed is reported. */
export async function lateEvents(context: BrowserContext): Promise<void> {
  // Not a timer or a frame of the page: a test may have stopped its clock.
  const turn = () =>
    new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        port1.close();
        resolve();
      };
      port2.postMessage(null);
    });
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    giveUp = setTimeout(resolve, LATE_MS);
  });
  // A page that is closed, or closes meanwhile, has nothing more to say.
  const turns = context.pages().map((page) => page.evaluate(turn).catch(() => {}));
  await Promise.race([Promise.all(turns), limit]);
  clearTimeout(giveUp);
}

/** `text` with only the origin of each address in it, since the rest can hold a key. */
const withoutPaths = (text: string) =>
  text.replace(/(https?:\/\/)(?:[^\s/?#@]*@)?([^\s/?#'"<>(),;]+)[^\s"]*/gi, '$1$2');

// No test reaches a GIF provider or a wiki: a request to one that no route of the test answers is stopped here, and
// fails it. So does anything that the policy of a page refuses.
export const guarded = base.extend<{ strays: string[]; violations: string[]; countedWrites: void }>({
  strays: [
    async ({ browser }, use) => {
      const strays: string[] = []; // the origins asked, without the path, which can hold a key
      // The route that was added last goes first, so this one gets only what is left over.
      const guard = (context: BrowserContext) =>
        context.route(
          (url) => OUTSIDE.test(url.hostname),
          (route) => {
            strays.push(new URL(route.request().url()).origin);
            return route.abort();
          },
        );
      // Also the contexts a test makes for itself.
      const onContext = (context: BrowserContext) => void guard(context);
      browser.on('context', onContext);
      await Promise.all(browser.contexts().map(guard));
      await use(strays);
      browser.off('context', onContext);
      expect(strays).toEqual([]);
    },
    { auto: true },
  ],
  violations: [
    // With `context`, so that its pages are still open when the test has ended.
    async ({ browser, context: own }, use) => {
      const violations: string[] = [];
      const watch = (context: BrowserContext) =>
        Promise.all([
          context.exposeBinding('reportViolation', (_, violation: string) => void violations.push(violation)),
          context.addInitScript(reportViolations),
        ]);
      const onContext = (context: BrowserContext) => void watch(context);
      browser.on('context', onContext);
      await Promise.all(browser.contexts().map(watch));
      await use(violations);
      await Promise.all([...new Set([own, ...browser.contexts()])].map(lateEvents));
      browser.off('context', onContext);
      expect(violations).toEqual([]);
    },
    { auto: true },
  ],
  // For `writesDone`.
  countedWrites: [
    async ({ context }, use) => {
      await context.addInitScript(countWrites);
      await use();
    },
    { auto: true },
  ],
});

// Every test also fails on an uncaught error or anything logged as one.
export const test = guarded.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(withoutPaths(error.message)));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(withoutPaths(message.text()));
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

// Frames come every 16 ms, so each wait is a little longer than what it waits for.
export const FRAMES = 50;
export const HITUNG = 3000 + FRAMES;
export const KILAS = 800 + FRAMES;
export const JEDA = 3000 + FRAMES;

// The main button of a screen does nothing for this long after the screen has come up.
export const SETTLE = 400;

export const stage = (page: Page) => page.locator('[data-phase]');
export const card = (page: Page) => page.locator('[data-card]');
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

// Waits until a screen that has just come up takes taps: on the clock of the test, or in a test without one for real.
export async function settle(page: Page) {
  const real = await page.evaluate(() => performance.now.toString().includes('[native code]'));
  if (real) await page.waitForTimeout(SETTLE);
  else await page.clock.runFor(SETTLE);
}

// Presses a button that has just come up, once it listens.
export async function goOn(page: Page, name: string) {
  await expect(button(page, name)).toBeVisible();
  await settle(page);
  await button(page, name).click();
}

// Taps a ready screen that has just come up, once it listens.
export async function tapReady(page: Page) {
  await expectPhase(page, 'siap');
  await settle(page);
  await stage(page).click();
}

export async function openSetup(page: Page) {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00') });
  await page.goto('/jidatan/');
  await expect(button(page, 'mulai')).toBeVisible();
  // From here on time only moves in `runFor`, so nothing depends on how fast the test runs.
  await page.clock.pauseAt(new Date('2026-01-01T11:00:00'));
}

export async function startSession(page: Page) {
  await openSetup(page);
  await pickAndStart(page);
}

export async function openSettings(page: Page) {
  await page.locator('summary').click();
  await expect(page.locator('details')).toHaveAttribute('open');
}

export const answerSwitch = (page: Page) => page.getByRole('checkbox', { name: 'liat jawaban dulu', exact: true });

// The times of the two groups share their names, so a choice is looked up within its group.
const timeChoice = (page: Page, group: string, name: string) =>
  page.getByRole('group', { name: group, exact: true }).getByRole('radio', { name, exact: true });
export const cardTime = (page: Page, name: string) => timeChoice(page, 'waktu per kartu', name);
export const turnTime = (page: Page, name: string) => timeChoice(page, 'waktu per giliran', name);

// Like `startSession`, with a stop on the answer after benar and waktu abis.
export async function startSessionWithAnswers(page: Page) {
  await openSetup(page);
  await openSettings(page);
  await answerSwitch(page).check();
  await pickAndStart(page);
}

export const namedSwitch = (page: Page) => page.getByRole('checkbox', { name: 'pake nama pemain', exact: true });
export const cardsChoice = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
export const playerField = (page: Page) => page.getByRole('textbox', { name: 'nama pemain', exact: true });

// From a fresh setup to the players screen, with "Jajan Mulu" ticked.
export async function openPlayers(page: Page) {
  await openSettings(page);
  await namedSwitch(page).check();
  await deckBox(page, /Jajan Mulu/).check();
  await button(page, 'lanjut').click();
  await expect(playerField(page)).toBeVisible();
}

export async function addPlayers(page: Page, names: readonly string[]) {
  for (const name of names) {
    await playerField(page).fill(name);
    await playerField(page).press('Enter');
    await expect(playerField(page)).toHaveValue('');
  }
}

export async function startNamedSession(page: Page, names: readonly string[]) {
  await openSetup(page);
  await openPlayers(page);
  await cardsChoice(page, 'gak nulis').check();
  await addPlayers(page, names);
  await goOn(page, 'mulai');
  await expectPhase(page, 'siap');
  await settle(page); // so that the next tap counts
}

// Call before the page is opened.
export async function denySensors(page: Page) {
  await page.addInitScript(() => {
    for (const name of ['DeviceOrientationEvent', 'DeviceMotionEvent']) {
      const type = Reflect.get(window, name) ?? class extends Event {};
      Reflect.set(type, 'requestPermission', () => Promise.resolve('denied'));
      Reflect.set(window, name, type);
    }
  });
}

// Call before the page is opened. The question about the sensors stays open until the returned function allows them.
export async function holdSensors(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const answer = new Promise((resolve) => Reflect.set(window, 'allow', () => resolve('granted')));
    for (const name of ['DeviceOrientationEvent', 'DeviceMotionEvent']) {
      const type = Reflect.get(window, name) ?? class extends Event {};
      Reflect.set(type, 'requestPermission', () => {
        Reflect.set(window, 'asked', true);
        return answer;
      });
      Reflect.set(window, name, type);
    }
  });
  return async () => {
    expect(await page.evaluate(() => Reflect.get(window, 'asked'))).toBe(true);
    await page.evaluate(() => Reflect.get(window, 'allow')());
  };
}

export async function pickAndStart(page: Page) {
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
  await settle(page); // so that the next tap counts
}

export async function expectPhase(page: Page, phase: string) {
  await expect(stage(page)).toHaveAttribute('data-phase', phase);
}

export async function passCountdown(page: Page): Promise<string> {
  await expectPhase(page, 'hitung');
  await page.clock.runFor(HITUNG);
  return readCard(page);
}

// Without a sensor the cover lasts a fixed time.
export async function passCover(page: Page): Promise<string> {
  await expectPhase(page, 'jeda');
  await page.clock.runFor(JEDA);
  return readCard(page);
}

// How much of the width of the stage the bar takes, from 0 to 1.
export async function timerShare(page: Page): Promise<number> {
  const [bar, whole] = [await boxOf(page.locator('[data-timer]')), await boxOf(stage(page))];
  return bar.width / whole.width;
}

export async function readCard(page: Page): Promise<string> {
  await expectPhase(page, 'kartu');
  await expect(card(page)).not.toBeEmpty();
  return card(page).innerText();
}

export async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (box === null) throw new Error(`not on screen: ${target}`);
  return box;
}

// For text that lets the pointer through to what lies under it, which `click` and `tap` wait out.
export async function centreOf(target: Locator): Promise<[x: number, y: number]> {
  const box = await boxOf(target);
  return [box.x + box.width / 2, box.y + box.height / 2];
}

/** What only the lines that credit a picture have, to tell them from the cards on the recap. */
export const CREDITED = 'via Wikimedia Commons';

const total = (page: Page, outcome: string) => page.locator(`[data-total="${outcome}"] dd`);

export async function expectTotals(page: Page, benar: number, lewat: number, waktuAbis: number) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('rekap');
  await expect(total(page, 'benar')).toHaveText(String(benar));
  await expect(total(page, 'lewat')).toHaveText(String(lewat));
  await expect(total(page, 'waktu-abis')).toHaveText(String(waktuAbis));
}

// What the page has stored under a key. The page must have opened its database already.
export function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (name) =>
      new Promise<unknown>((resolve, reject) => {
        const opening = indexedDB.open('zaydan-games');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const reading = db.transaction('kv').objectStore('kv').get(name);
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            db.close();
            resolve(reading.result);
          };
        };
      }),
    key,
  );
}

/**
 * Waits until the page has nothing left to write. What is on the screen does not tell: a change shows at once, and is
 * written behind it. The game begins a write that waits for another one as soon as that has ended, before the page can
 * be asked anything, so there is no moment between the two without a write.
 */
export async function writesDone(page: Page) {
  // The game's first writes wait for its database to open. This request gets its answer after that one.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open('zaydan-games');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          opening.result.close();
          resolve();
        };
      }),
  );
  // Longer than for what is on the screen: a slow machine can have several in line.
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'openWrites')()), { timeout: 15_000 }).toBe(0);
}

/** Loads the page again once all it has to write is stored. A reload before that loses the rest. */
export async function reloadStored(page: Page) {
  await writesDone(page);
  await page.reload();
}

// Another page holds a store with a transaction that it keeps busy, so everything else on it waits for the release.
export async function holdStore(context: BrowserContext, name: string): Promise<() => Promise<void>> {
  const holder = await context.newPage();
  await holder.goto('/');
  await holder.evaluate(
    (storeName) =>
      new Promise<void>((resolve) => {
        const opening = indexedDB.open('zaydan-games');
        opening.onsuccess = () => {
          const held = opening.result.transaction(storeName, 'readwrite').objectStore(storeName);
          const keepBusy = () => {
            if (Reflect.get(window, 'released')) return;
            held.get('any').onsuccess = keepBusy;
          };
          held.get('any').onsuccess = () => {
            keepBusy();
            resolve();
          };
        };
      }),
    name,
  );
  return () => holder.evaluate(() => void Reflect.set(window, 'released', true));
}

// From now until the next load or `allowDeckSaves`, storage refuses the decks whose name starts with `prefix`, or only
// the first `times` of them.
export async function refuseDeckSaves(page: Page, prefix = '', times = Infinity) {
  await page.evaluate(([start, most]) => {
    let left = most;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const refuses = this.name === 'decks' && left > 0 && !Reflect.get(window, 'allowed');
      if (refuses && String(Reflect.get(value, 'name')).startsWith(start)) {
        left -= 1;
        throw new DOMException('no room', 'QuotaExceededError');
      }
      return put.call(this, value, key);
    };
  }, [prefix, times] as const);
}

/** From now until the next load, a deck takes a second and a half to be stored; a reload before that loses it. */
export async function slowDeckSaves(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (this.name === 'decks') {
        const end = performance.now() + 1500;
        // A transaction is only done once nothing more is asked of it.
        const keepBusy = () => {
          if (performance.now() < end) this.get('any').onsuccess = keepBusy;
        };
        keepBusy();
      }
      return request;
    };
  });
}

/** The part of a link after the address, made without the editor. */
export async function fragmentOf(shared: SharedDeck): Promise<string> {
  const json = new TextEncoder().encode(encodeShared(shared));
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return linkFragment(toBase64Url(packLink(json, new Uint8Array(await new Response(stream).arrayBuffer()))));
}

export const allowDeckSaves = (page: Page) => page.evaluate(() => void Reflect.set(window, 'allowed', true));

export const deckBox = (page: Page, name: string | RegExp) => page.getByRole('checkbox', { name });
export const newCard = (page: Page) => page.getByRole('textbox', { name: 'kartu baru', exact: true });
export const cardCount = (page: Page, n: number) => page.getByText(`${n} kartu`, { exact: true });

// From the setup to the editor on a new deck, past the message about installing when it shows.
export async function openNewDeck(page: Page) {
  const stay = button(page, 'lanjut di sini aja');
  await button(page, 'bikin deck').click();
  await expect(stay.or(newCard(page))).toBeVisible();
  if (await stay.isVisible()) await goOn(page, 'lanjut di sini aja');
  await expect(newCard(page)).toBeVisible();
  await settle(page); // so that the editor can be left at once
}

// Removes a card in an editor whose cards are open.
export async function removeCard(page: Page, text: string) {
  await button(page, `hapus kartu ${text}`).click();
  await goOn(page, 'hapus');
}

// Pastes into the field that has the focus. The context needs the permissions of the clipboard.
export async function pasteText(page: Page, text: string) {
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
  await page.keyboard.press('ControlOrMeta+V');
}

// From the setup to an editor that holds these cards, which are saved.
export async function makeDeck(page: Page, cards: readonly string[]) {
  await openNewDeck(page);
  for (const text of cards) {
    await newCard(page).fill(text);
    await newCard(page).press('Enter');
    await expect(newCard(page)).toHaveValue('');
  }
  await expect(cardCount(page, cards.length)).toBeVisible();
  await expect(page.getByText('kesimpen di perangkat ini')).toBeVisible();
}

// Adds a card with a photo from the gallery, in an editor that is open.
export async function addPhotoCard(page: Page, text: string) {
  const draft = page.getByRole('group', { name: 'kartu baru', exact: true });
  const buffer = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#0a7' } }).jpeg().toBuffer();
  const opening = page.waitForEvent('filechooser');
  await draft.getByRole('button', { name: 'foto dari galeri', exact: true }).click();
  await (await opening).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer });
  await expect(draft.locator('img')).toHaveCount(1);
  await newCard(page).fill(text);
  await newCard(page).press('Enter');
  await expect(newCard(page)).toHaveValue('');
}

// Texts without a pattern that compression could use, the same ones on every run.
export function noise(count: number, length: number): string[] {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let state = 1;
  const next = () => letters[(state = (state * 48271) % 2147483647) % letters.length];
  return Array.from({ length: count }, () => Array.from({ length }, next).join(''));
}
