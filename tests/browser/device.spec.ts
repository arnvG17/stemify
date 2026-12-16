import { expect, test } from '@playwright/test';
import { song } from './fixtures';

test('allows ten-minute recordings in careful mode, rejects longer clips before decoding, and stays within phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 4 });
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
    // Decoding must never be attempted for a clip rejected by metadata preflight.
    OfflineAudioContext.prototype.decodeAudioData = () => { throw new Error('UNEXPECTED_DECODE'); };
  });
  const modelRequests: string[] = [];
  page.on('request', request => { if (/huggingface.co|\/__models\//.test(request.url())) modelRequests.push(request.url()); });
  await page.goto('/#stems');
  const check = page.getByRole('region', { name: 'Device processing check' });
  await expect(check).toContainText('Careful mode');
  await expect(check).toContainText('10 minutes');
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song(601, 8000));
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('longer than 10 minutes');
  expect(modelRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('recognizes interrupted processing and keeps the ten-minute limit with recovery settings', async ({ page }) => {
  await page.goto('/#stems');
  await page.evaluate(() => sessionStorage.setItem('stemify-processing-incomplete-v1', String(Date.now())));
  await page.reload();
  const check = page.getByRole('region', { name: 'Device processing check' });
  await expect(check).toContainText('Recovery mode');
  await expect(check).toContainText('10 minutes');
});

test('blocks a known low-memory device before downloading any model', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 2 }));
  await page.goto('/#stems');
  await expect(page.getByRole('region', { name: 'Device processing check' })).toContainText('Separation limited');
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song());
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('too little memory');
});
