import { defineConfig } from '@playwright/test';

// Lightweight, non-inference checks against the published device policy.
export default defineConfig({
  testDir: 'tests/browser', testMatch: 'device.spec.ts', timeout: 60_000, workers: 1,
  outputDir: 'test-results/production',
  use: { baseURL: process.env.AUDIO_LAB_BASE_URL || 'https://stemify.kriv.workers.dev/',
    channel: 'chrome', headless: true, screenshot: 'only-on-failure' },
});
