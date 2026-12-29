import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:8788';

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: url },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Serves dist/, so run `pnpm build` first.
  webServer: {
    command: 'pnpm preview',
    url,
    reuseExistingServer: !process.env.CI,
    env: { WRANGLER_HIDE_BANNER: 'true' },
  },
});
