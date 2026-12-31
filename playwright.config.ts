import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:8788';

const PHONE_SPEC = '**/phone.spec.ts';
const phone = { browserName: 'chromium', hasTouch: true, isMobile: true, deviceScaleFactor: 3 } as const;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  // The second try is there for its trace. A test that needed it still fails the run.
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: !!process.env.CI,
  use: { baseURL: url, trace: 'on-first-retry' },
  projects: [
    { name: 'chromium', testIgnore: PHONE_SPEC, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'phone-landscape',
      testMatch: PHONE_SPEC,
      // What is left of the height once the browser's own bars are on screen.
      use: { ...phone, viewport: { width: 844, height: 292 } },
    },
    {
      name: 'phone-portrait',
      testMatch: PHONE_SPEC,
      use: { ...phone, viewport: { width: 390, height: 844 } },
    },
  ],
  // Serves dist/, so run `pnpm build` first.
  webServer: {
    command: 'pnpm preview',
    url,
    reuseExistingServer: !process.env.CI,
    env: { WRANGLER_HIDE_BANNER: 'true' },
  },
});
