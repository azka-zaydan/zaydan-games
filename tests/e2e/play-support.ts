import { type Page, expect, test as base } from '@playwright/test';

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

export async function readCard(page: Page): Promise<string> {
  await expectPhase(page, 'kartu');
  await expect(card(page)).not.toBeEmpty();
  return card(page).innerText();
}

const total = (page: Page, outcome: string) => page.locator(`[data-total="${outcome}"]`);

export async function expectTotals(page: Page, benar: number, lewat: number, waktuAbis: number) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('rekap');
  await expect(total(page, 'benar')).toContainText(String(benar));
  await expect(total(page, 'lewat')).toContainText(String(lewat));
  await expect(total(page, 'waktu-abis')).toContainText(String(waktuAbis));
}
