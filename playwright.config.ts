import { defineConfig } from '@playwright/test';
const port = Number(process.env.STEMIFY_TEST_PORT || 5173);
const preview = process.env.STEMIFY_TEST_PREVIEW === '1';
export default defineConfig({
  testDir: 'tests/browser', timeout: 120_000, workers: 1,
  use: { baseURL: `http://127.0.0.1:${port}`, channel: 'chrome', headless: true, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: `npm run ${preview ? 'preview' : 'dev'} -- --port ${port}`, url: `http://127.0.0.1:${port}`, reuseExistingServer: true },
});
