import { test, expect } from '@playwright/test';
import { song } from './fixtures';
import { videoLookupFixture, VIDEO_SOURCE } from './video-fixture';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36' });

test('phones have automatic processing without the processor panel or routine technical copy', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'deviceMemory', { value: 4 }); Object.defineProperty(navigator, 'gpu', { value: undefined }); });
  for (const tool of ['vocals', 'stems']) {
    await page.goto('/#' + tool);
    await expect(page.getByRole('region', { name: 'Device processing check' })).toHaveCount(0);
    await expect(page.getByLabel('Processing mode', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Separation may exceed your device’s memory.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Upload file', exact: true })).toBeVisible();
  }
  for (const width of [320, 390, 844]) {
    await page.setViewportSize({ width, height: width > 800 ? 390 : 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('separation has an accessible waveform loader with real progress, a timer and cancellation', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'deviceMemory', { value: 4 }); Object.defineProperty(navigator, 'gpu', { value: undefined }); });
  await page.route(/\/(?:src\/workers\/(?:mobile-vocals)\.worker\.ts|assets\/(?:mobile-vocals)\.worker-[^/]+\.js)(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', headers: { 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin' }, body: `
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
  await expect(loader).toContainText('About 1:30 left');
  await expect(loader.locator('.separation-status-bottom')).toContainText('0:01', { timeout: 4000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(loader.locator('.separation-status-wave i').first()).toHaveCSS('animation-name', 'none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await loader.getByRole('button', { name: 'Cancel', exact: true }).tap();
  await expect(loader).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove vocals', exact: true })).toBeEnabled();
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
});

test('mobile MP3 needs only the same-origin endpoint, even with external lookup blocked', async ({ page }) => {
  const external: string[] = [];
  await page.route('https://prexzyapis.com/**', route => { external.push(route.request().url()); return route.abort(); });
  await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
  await page.route('**/api/youtube/import', route => {
    expect(new URL(route.request().url()).origin).toBe(new URL(page.url()).origin);
    expect(route.request().postDataJSON()).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' });
    return route.fulfill({ path: 'tests/fixtures/video.mp4', contentType: 'video/mp4' });
  });
  await page.goto('/#yt-mp3');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  const saving = page.waitForEvent('download', { timeout: 20000 });
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/\.mp3$/);
  const { parseFile } = await import('music-metadata');
  expect((await parseFile((await file.path())!)).format.duration).toBeGreaterThan(0);
  expect(external).toEqual([]);
});

test('a failed model download keeps the song and closes the worker', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 2 });
    Object.defineProperty(navigator, 'gpu', { get() { throw Error('GPU discovery is not allowed'); } });
  });
  await page.route('**/__models/**', route => route.fulfill({ status: 404 }));
  await page.route('https://huggingface.co/**', route => route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.goto('/#vocals');
  await page.getByLabel('Choose audio file').setInputFiles(song(2));
  await page.getByRole('button', { name: 'Remove vocals' }).click();
  await expect(page.getByRole('alert')).toContainText('Model download unavailable', { timeout: 18000 });
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await expect(page.getByRole('button', { name: 'Remove vocals' })).toBeEnabled();
});

test('a small memory budget rejects oversized audio before decode', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 2 });
    OfflineAudioContext.prototype.decodeAudioData = () => { throw Error('Unexpected decode'); };
  });
  await page.goto('/#vocals');
  await page.getByLabel('Choose audio file').setInputFiles(song(575, 8000));
  await page.getByRole('button', { name: 'Remove vocals' }).click();
  await expect(page.getByRole('alert')).toContainText('memory');
});

test('mobile MP3 recovers from a service outage via the desktop lookup without sending audio to a second origin', async ({ page }) => {
  await videoLookupFixture(page);
  let calls = 0;
  await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
  await page.route('**/api/youtube/import', route => {
    expect(new URL(route.request().url()).origin).toBe(new URL(page.url()).origin);
    if (++calls === 1) return route.fulfill({ status: 503, json: { error: 'Service unavailable.' } });
    expect(route.request().postDataJSON()).toMatchObject({ ...VIDEO_SOURCE, browserRetry: true });
    return route.fulfill({ path: 'tests/fixtures/video.mp4', contentType: 'video/mp4' });
  });
  await page.goto('/#vocals');
  await expect(page.getByLabel('Extra isolation')).toBeChecked();
  await page.getByLabel('Extra isolation').uncheck();
  await page.getByRole('button', { name: 'YouTube link' }).click();
  await page.getByLabel('YouTube video link').fill('https://music.youtube.com/watch?v=jNQXAC9IVRw&si=abc');
  for (const label of ['Download MP3', 'Save MP3 again']) {
    const saving = page.waitForEvent('download', { timeout: 25000 });
    await page.getByRole('button', { name: label, exact: true }).click();
    expect((await saving).suggestedFilename()).toBe('YouTube audio.mp3');
  }
  expect(calls).toBe(2);
});

test('mobile respects throttling without another request', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
  await page.route('**/api/youtube/import', route => {
    calls++;
    return route.fulfill({ status: 429, json: { error: 'Busy.' }, headers: { 'Retry-After': '45' } });
  });
  await page.route('https://prexzyapis.com/**', route => { calls++; return route.abort(); });
  await page.goto('/#yt-mp3');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('45 seconds');
  expect(calls).toBe(1);
});

test('Android with no compatible decoder downloads a backup MP3 without retrying conversion', async ({ page }) => {
  await page.addInitScript(() => { OfflineAudioContext.prototype.decodeAudioData = () => { throw Error('Unsupported codec'); }; });
  let count = 0;
  await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
  await page.route('**/api/youtube/import', route => {
    if (++count === 1) return route.fulfill({ path: 'tests/fixtures/video.mp4', contentType: 'video/mp4' });
    expect(route.request().postDataJSON().conversionFailed).toBe(true);
    return route.fulfill({ path: 'tests/fixtures/tone.mp3', headers: { 'Content-Type': 'audio/mpeg', 'X-Audio-Duration': '2', 'X-Audio-Title': 'Backup' } });
  });
  await page.goto('/#yt-mp3');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  const downloading = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  expect((await downloading).suggestedFilename()).toBe('Backup.mp3');
  expect(count).toBe(2);
});
