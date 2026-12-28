import { expect, test, type Page } from '@playwright/test';
import { song } from './fixtures';

// Build the local preview with VITE_PHONE_SERVER=verified before running.
// The test intercepts every API request. No recordings leave this computer.
test.skip(process.env.VITE_PHONE_SERVER !== 'verified', 'Requires the local server-enabled test build.');
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/145 Mobile' });
async function setup(page: Page, status = 200) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 1 }));
  let ready = false, uploads = 0, revoked = 0;
  const audio = song(95, 8000).buffer;
  await page.route('**/api/phone/*', async route => {
    const action = route.request().url().split('/').pop()!;
    if (action === 'check') return route.fulfill({ status, json: { available: true } });
    if (action === 'reserve') return route.fulfill({ json: { key: 'only-pending' } });
    if (action === 'upload') {
      uploads++;
      return route.fulfill({ status: 202 });
    }
    if (action === 'status') return route.fulfill({ json: { state: ready ? 'ready' : 'processing', progress: .42, eta: 80 } });
    if (action === 'claim') return route.fulfill({ json: { key: 'only-ready', remainingMs: 300000 } });
    if (action === 'cancel') { revoked++; return route.fulfill({ json: {} }); }
    expect(route.request().headers().authorization).toBe('Bearer only-ready');
    return route.fulfill({ body: audio, contentType: 'audio/wav' });
  });
  await page.goto('/#vocals');
  await page.getByLabel('Choose audio file').setInputFiles(song(2));
  await page.getByRole('button', { name: 'Remove vocals' }).click();
  return { uploads: () => uploads, finish: () => { ready = true; }, revoked: () => revoked };
}
test('no upload after declining, full capacity, or cancellation', async ({ page }) => {
  const state = await setup(page);
  await page.getByText('Keep audio here').click();
  await expect(page.getByRole('alert')).toContainText('memory');
  expect(state.uploads()).toBe(0);
  await page.getByRole('button', { name: 'Remove vocals' }).click();
  await page.getByText('Allow on this site').click();
  await expect.poll(state.uploads).toBe(1);
  await page.getByText('Cancel', { exact: true }).click();
  await expect.poll(state.revoked).toBe(1);
  await page.getByRole('button', { name: 'Remove vocals' }).click();
  await expect.poll(state.uploads).toBe(2);
  await page.getByText('Cancel', { exact: true }).click();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Models & storage').click();
  await page.getByRole('button', { name: 'Revoke server permission' }).click();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Remove vocals' }).click();
  await expect(page.getByText('Allow on this site')).toBeVisible();
  expect(state.uploads()).toBe(2);
});
test('full queue blocks upload before asking permission', async ({ page }) => {
  const state = await setup(page, 409);
  await expect(page.getByRole('alert')).toContainText('busy');
  expect(state.uploads()).toBe(0);
});
test('resume processing on reload, switch tracks at 1:20, download and revoke on reload', async ({ page }) => {
  const state = await setup(page);
  await page.getByText('Allow on this site').click();
  await expect(page.getByText('42%')).toBeVisible();
  await page.reload();
  await expect(page.getByText('42%')).toBeVisible();
  state.finish();
  const panel = page.getByRole('region', { name: 'Server tracks' });
  await expect(panel).toBeVisible({ timeout: 10000 });
  expect(state.uploads()).toBe(1);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('only-');
  const audio = panel.locator('audio');
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.duration)).toBe(95);
  await audio.evaluate((a: HTMLAudioElement) => { a.currentTime = 80; });
  for (const name of ['Vocals', 'Instrumental']) {
    await panel.getByRole('button', { name, exact: true }).click();
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeCloseTo(80, 0);
    const download = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Download ' + name + (name === 'Vocals' ? ' MP3' : ' WAV') }).click();
    expect((await download).suggestedFilename()).toContain(name);
  }
  // Playwright detaches page routes before a real reload's keepalive
  // request can be observed. Check pagehide, then reload for key loss.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect.poll(state.revoked).toBe(1);
  await page.reload();
  await expect(panel).toHaveCount(0);
  expect(state.uploads()).toBe(1);
});
test('local timer removes expired tracks without network access', async ({ page, context }) => {
  const state = await setup(page);
  state.finish();
  await page.getByText('Allow on this site').click();
  await expect(page.getByText('Save your tracks')).toBeVisible();
  await context.setOffline(true);
  await page.clock.install();
  await page.clock.fastForward(301000);
  await expect(page.getByText('Save your tracks')).toHaveCount(0);
});
