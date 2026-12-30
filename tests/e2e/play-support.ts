import { type Locator, type Page, expect, test as base } from '@playwright/test';

// Every test fails on an uncaught error or anything logged as one.
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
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

export const stage = (page: Page) => page.locator('[data-phase]');
export const card = (page: Page) => page.locator('[data-card]');
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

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

// Like `startSession`, with a stop on the answer after benar and waktu abis.
export async function startSessionWithAnswers(page: Page) {
  await openSetup(page);
  await openSettings(page);
  await answerSwitch(page).check();
  await pickAndStart(page);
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

export async function pickAndStart(page: Page) {
  await page.getByRole('checkbox', { name: /Jajan Mulu/ }).check();
  await button(page, 'mulai').click();
  await expectPhase(page, 'siap');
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

const total = (page: Page, outcome: string) => page.locator(`[data-total="${outcome}"] dd`);

export async function expectTotals(page: Page, benar: number, lewat: number, waktuAbis: number) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('rekap');
  await expect(total(page, 'benar')).toHaveText(String(benar));
  await expect(total(page, 'lewat')).toHaveText(String(lewat));
  await expect(total(page, 'waktu-abis')).toHaveText(String(waktuAbis));
}
