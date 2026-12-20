import { test, expect } from '@playwright/test';
import { song } from './fixtures';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36' });

test('phones have automatic processing without the processor panel or routine technical copy', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'deviceMemory', { value: 4 }); Object.defineProperty(navigator, 'gpu', { value: undefined }); });
  for (const tool of ['vocals', 'stems']) {
    await page.goto('/#' + tool);
    await expect(page.getByRole('region', { name: 'Device processing check' })).toHaveCount(0);
    await expect(page.getByLabel('Processing mode', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Separation may exceed your device’s memory.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Browse files', exact: true })).toBeVisible();
  }
  for (const width of [320, 390, 844]) {
    await page.setViewportSize({ width, height: width > 800 ? 390 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('separation has an accessible waveform loader with real progress, a timer and cancellation', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'deviceMemory', { value: 4 }); Object.defineProperty(navigator, 'gpu', { value: undefined }); });
  await page.route(/\/(?:src\/workers\/(?:processing|vocals)\.worker\.ts|assets\/(?:processing|vocals)\.worker-[^/]+\.js)(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', headers: { 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin' }, body: `
    self.onmessage = ({ data }) => {
      self.postMessage({ type: 'progress', id: data.id, stage: 'processing', progress: .25, detail: 'CPU WASM SHA-256 diagnostic text should stay out of the loader', etaSeconds: 90 });
    };
  ` }));
  await page.goto('/#vocals');
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song(3));
  await page.getByRole('button', { name: 'Remove vocals', exact: true }).click();
  const loader = page.getByRole('status', { name: 'Processing status' });
  await expect(loader).toContainText('Separating vocals & music');
  await expect(loader).toContainText('25%');
  await expect(loader.getByRole('progressbar', { name: 'Processing progress' })).toHaveAttribute('value', '0.25');
  await expect(loader).not.toContainText('SHA-256');
  await expect(loader).toContainText('About 2 min left');
  await expect(loader.locator('.separation-status-bottom')).toContainText('0:01', { timeout: 4000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(loader.locator('.separation-status-wave i').first()).toHaveCSS('animation-name', 'none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await loader.getByRole('button', { name: 'Cancel', exact: true }).tap();
  await expect(loader).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove vocals', exact: true })).toBeEnabled();
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
});
