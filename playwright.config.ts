import { defineConfig } from '@playwright/test';

import { WOODPECKER_URL, CHROMIUM_ARGS } from './test/env.ts';

export default defineConfig({
  testDir: './test',
  globalSetup: './test/seed.ts',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: WOODPECKER_URL,
    storageState: 'test/.auth/state.json',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: { args: CHROMIUM_ARGS },
  },
});
