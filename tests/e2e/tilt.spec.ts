import { type CDPSession, type Page, expect } from '@playwright/test';
import { landscapeAngles } from '../../src/core/tilt/synthetic';
import { centreOf, expectPhase, expectTotals, pickAndStart, readCard, test as base } from './play-support';

// These run in real time: a countdown takes 3 seconds and starts after the pose is held for 0.6.
const COUNTDOWN = { timeout: 10_000 };
const ON_FOREHEAD = 10;
const LOWERED = -80;
const NODDED = -30; // far enough to answer, and still upright

const SEND_EVERY_MS = 25;
const ALPHA_STEP = 0.2; // Chromium drops a reading that is within 0.1 degrees of the one before it

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// A phone that reports how it is held through Chromium's sensor override, without a break until it is
// switched off: the game takes a silent sensor for a missing one.
class Phone {
  private movement = { from: LOWERED, to: LOWERED, startedAt: 0, ms: 0 };
  private sent = 0;
  private isOn = true;
  private readonly reporting: Promise<unknown>;

  constructor(private readonly cdp: CDPSession) {
    // Resolves with what went wrong, so that a failure waits for `off` to be thrown.
    this.reporting = this.report().catch((error: unknown) => error);
  }

  async hold(tilt: number, ms: number): Promise<void> {
    await this.ramp(tilt, tilt, ms);
  }

  async ramp(from: number, to: number, ms: number): Promise<void> {
    this.movement = { from, to, startedAt: performance.now(), ms };
    await wait(ms);
  }

  async off(): Promise<void> {
    this.isOn = false;
    const failure = await this.reporting;
    if (failure !== undefined) throw failure;
  }

  private tilt(): number {
    const { from, to, startedAt, ms } = this.movement;
    const done = ms === 0 ? 1 : Math.min(1, (performance.now() - startedAt) / ms);
    return from + (to - from) * done;
  }

  private async report(): Promise<void> {
    while (this.isOn) {
      const { beta, gamma } = landscapeAngles(this.tilt());
      await this.cdp.send('DeviceOrientation.setDeviceOrientationOverride', {
        alpha: (this.sent++ * ALPHA_STEP) % 360,
        beta: beta === 180 ? -180 : beta, // the same angle; the override only takes [-180, 180)
        gamma,
      });
      await wait(SEND_EVERY_MS);
    }
  }
}

const test = base.extend<{ phone: Phone }>({
  phone: async ({ page, context }, use) => {
    // Headless Chromium leaves these at 'prompt' and then only ever reports an empty reading.
    await context.grantPermissions(['accelerometer', 'gyroscope', 'magnetometer']);
    await recordStage(page);
    const phone = new Phone(await context.newCDPSession(page));
    await use(phone);
    await phone.off();
  },
});

interface Shown {
  phase: string;
  text: string;
}

// Some of what the stage shows is gone within a second, so the page itself keeps a record of all of it.
async function recordStage(page: Page) {
  await page.addInitScript(() => {
    const shown: { phase: string; text: string }[] = [];
    Reflect.set(window, 'shown', shown);
    new MutationObserver(() => {
      const stage = document.querySelector<HTMLElement>('[data-phase]');
      if (stage) shown.push({ phase: stage.dataset.phase ?? '', text: stage.innerText });
    }).observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-phase'] });
  });
}

const shown = (page: Page): Promise<Shown[]> => page.evaluate(() => Reflect.get(window, 'shown'));

async function phasesShown(page: Page): Promise<string[]> {
  const phases = (await shown(page)).map(({ phase }) => phase);
  return phases.filter((phase, i) => phase !== phases[i - 1]);
}

async function flashesShown(page: Page): Promise<string[]> {
  const flashes = (await shown(page)).filter(({ phase }) => phase === 'kilas').map(({ text }) => text.trim());
  return flashes.filter((text, i) => text !== flashes[i - 1]);
}

async function waitForCard(page: Page): Promise<string> {
  await expect(page.locator('[data-phase="kartu"]')).toBeVisible(COUNTDOWN);
  return readCard(page);
}

test.beforeEach(async ({ page, phone }) => {
  test.setTimeout(60_000);
  await phone.hold(LOWERED, 0);
  await page.goto('/jidatan/');
});

test('the override reaches the page as sensor readings', async ({ page, phone }) => {
  await page.evaluate(() => {
    Reflect.set(window, 'readings', 0);
    window.addEventListener('deviceorientation', ({ gamma }) => {
      if (gamma !== null) Reflect.set(window, 'readings', Reflect.get(window, 'readings') + 1);
    });
  });
  await phone.hold(ON_FOREHEAD, 500);
  expect(await page.evaluate(() => Reflect.get(window, 'readings'))).toBeGreaterThanOrEqual(10);
});

test('a nod and a tilt back', async ({ page, phone }) => {
  await pickAndStart(page);
  await phone.hold(ON_FOREHEAD, 0);
  const a = await waitForCard(page);
  expect(await phasesShown(page)).toEqual(['siap', 'hitung', 'kartu']);
  const early = await shown(page);
  const hint = 'nunduk kalo bener, dongak kalo nyerah';
  expect(early.some(({ phase, text }) => phase === 'siap' && text.includes(hint))).toBe(true);

  await phone.hold(ON_FOREHEAD, 400);
  await phone.ramp(ON_FOREHEAD, -55, 200);
  await phone.hold(-55, 300);
  await expect.poll(() => flashesShown(page)).toEqual(['BENAR']);

  await phone.ramp(-55, ON_FOREHEAD, 300);
  const b = await waitForCard(page);
  expect(b).not.toBe(a);

  await phone.hold(ON_FOREHEAD, 400);
  await phone.ramp(ON_FOREHEAD, 50, 200);
  await phone.hold(50, 300);
  await expect.poll(() => flashesShown(page)).toEqual(['BENAR', 'LEWAT']);
  await expect(page.getByText('siap-siap')).toBeVisible();

  await phone.hold(ON_FOREHEAD, 2000);
  expect(await waitForCard(page)).not.toBe(b);
  expect(await phasesShown(page)).toEqual([
    ...['siap', 'hitung', 'kartu'],
    ...['kilas', 'jeda', 'kartu'],
    ...['kilas', 'jeda', 'kartu'],
  ]);

  await page.keyboard.press('Escape');
  await expectTotals(page, 1, 1, 0);
  expect((await shown(page)).filter(({ text }) => text.includes('sensor gak kebaca'))).toEqual([]);
});

test('a nod that swings back too far answers one card', async ({ page, phone }) => {
  await pickAndStart(page);
  await phone.hold(ON_FOREHEAD, 0);
  const first = await waitForCard(page);

  await phone.hold(ON_FOREHEAD, 400);
  await phone.ramp(ON_FOREHEAD, -55, 200);
  await phone.hold(-55, 300);
  await phone.ramp(-55, 45, 300);
  await phone.hold(45, 200);
  await phone.ramp(45, ON_FOREHEAD, 200);
  await phone.hold(ON_FOREHEAD, 2500);
  expect(await waitForCard(page)).not.toBe(first);
  expect(await flashesShown(page)).toEqual(['BENAR']);
  expect(await phasesShown(page)).toEqual(['siap', 'hitung', 'kartu', 'kilas', 'jeda', 'kartu']);
});

test('a small nod does nothing', async ({ page, phone }) => {
  await pickAndStart(page);
  await phone.hold(ON_FOREHEAD, 0);
  const shownCard = await waitForCard(page);
  await phone.hold(ON_FOREHEAD, 400);
  await phone.ramp(ON_FOREHEAD, -15, 500);
  await phone.ramp(-15, ON_FOREHEAD, 500);
  await phone.hold(ON_FOREHEAD, 300);
  expect(await readCard(page)).toBe(shownCard);
  expect(await flashesShown(page)).toEqual([]);

  // The same phone, nodding all the way, does answer.
  await phone.ramp(ON_FOREHEAD, -55, 200);
  await phone.hold(-55, 300);
  await expect.poll(() => flashesShown(page)).toEqual(['BENAR']);
});

test.describe('a phone that stays nodded', () => {
  test.use({ hasTouch: true, isMobile: true });

  const tapLine = (page: Page) => page.getByText('tap buat lanjut', { exact: true });
  const straighten = (page: Page) => page.getByText('tegakin lagi HP-nya, atau tap buat lanjut', { exact: true });

  // Answers a card with a nod and stays in it until the cover asks for the phone to be put back.
  async function nodAndStay(page: Page, phone: Phone): Promise<string> {
    await pickAndStart(page);
    await phone.hold(ON_FOREHEAD, 0);
    const answered = await waitForCard(page);
    await phone.hold(ON_FOREHEAD, 400);
    await phone.ramp(ON_FOREHEAD, NODDED, 200);
    await phone.hold(NODDED, 0);
    await expect(tapLine(page)).toBeVisible();
    await expect(straighten(page)).toBeVisible();
    await phone.hold(NODDED, 1500);
    await expectPhase(page, 'jeda');
    return answered;
  }

  test('gets the next card once it is lifted back, without a tap', async ({ page, phone }) => {
    const answered = await nodAndStay(page, phone);
    await phone.ramp(NODDED, ON_FOREHEAD, 300);
    expect(await waitForCard(page)).not.toBe(answered);
    // Coming back is not an answer to the new card.
    await phone.hold(ON_FOREHEAD, 1500);
    expect(await flashesShown(page)).toEqual(['BENAR']);
    expect(await phasesShown(page)).toEqual(['siap', 'hitung', 'kartu', 'kilas', 'jeda', 'kartu']);
  });

  test('gets the next card on a tap', async ({ page, phone }) => {
    const answered = await nodAndStay(page, phone);
    await page.touchscreen.tap(...(await centreOf(straighten(page))));
    expect(await waitForCard(page)).not.toBe(answered);
    expect(await flashesShown(page)).toEqual(['BENAR']);
  });
});
