import { test, expect, devices, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseBuffer } from 'music-metadata';
import { videoLookupFixture } from './video-fixture';

async function importerFixture(page: Page, mode: 'success' | 'slow' | 'failed' = 'success', home = false) {
  await videoLookupFixture(page);
  const audio = await readFile('tests/fixtures/tone.mp3');
  const thumbnail = await readFile('tests/fixtures/thumbnail.jpg');
  await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ body: thumbnail, contentType: 'image/jpeg' }));
  const state = { requests: 0, urls: [] as string[], settled: false };
  await page.route('**/api/youtube/import', async route => {
    const request = route.request();
    expect(new URL(request.url()).origin).toBe(new URL(page.url()).origin);
    expect(request.method()).toBe('POST');
    state.requests++; state.urls.push(request.postDataJSON().url);
    if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 1200));
    try {
      if (mode === 'failed') await route.fulfill({ status: 422, json: { error: 'This video is not publicly available.' } });
      else await route.fulfill({ body: audio, headers: { 'Content-Type': 'audio/mpeg', 'X-Audio-Title': 'Imported%20test%20tone', 'X-Audio-Duration': '2', 'X-Audio-Bytes': String(audio.length) } });
    } catch { /* Cancellation may close a pending routed request. */ }
    state.settled = true;
  });
  await page.goto(home ? '/#home' : '/#tempo');
  await page.getByRole('button', { name: 'YouTube link', exact: true }).click();
  await expect(page.getByRole('link', { name: /Connect helper/ })).toHaveCount(0);
  return state;
}

test('imports MP3 through the same-origin API, previews it, and exports transformed audio', async ({ page }) => {
  const state = await importerFixture(page);
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc?t=20');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.locator('.tempo-track strong')).toHaveText('Imported test tone.mp3', { timeout: 15000 });
  await expect(page.getByLabel('Original BPM')).toBeEnabled({ timeout: 15000 });
  expect(state.urls).toEqual(['https://www.youtube.com/watch?v=BaW_jenozKc']);
  await page.getByRole('spinbutton', { name: 'Original BPM' }).fill('100');
  await page.getByRole('spinbutton', { name: 'Target BPM' }).fill('125');
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download full track', exact: true })).toBeEnabled();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download full track', exact: true }).click();
  const bytes = await readFile((await (await event).path())!);
  expect(bytes.readUInt32LE(46)).toBe(70560);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('cancels a pending provider call and ignores its late response', async ({ page }) => {
  const state = await importerFixture(page, 'slow');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  const progress = page.getByRole('progressbar', { name: 'YouTube import progress' });
  await expect(progress).toHaveCount(1);
  await expect(progress).not.toHaveAttribute('value');
  await expect.poll(() => state.requests).toBe(1);
  await page.getByRole('button', { name: 'Cancel YouTube import' }).click();
  await expect(page.locator('.youtube-status')).toHaveText('Import cancelled.');
  await expect(progress).toHaveCount(0);
  await expect.poll(() => state.settled).toBe(true);
  await expect(page.getByRole('button', { name: 'Import audio', exact: true })).toBeEnabled();
  await expect(page.locator('.tempo-track')).toHaveCount(0);
});

test('rejects other websites locally and shows unavailable-video errors', async ({ page }) => {
  const state = await importerFixture(page, 'failed');
  await page.getByLabel('YouTube video link').fill('https://untrusted.example/video');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.locator('.youtube-error')).toContainText('one YouTube video');
  expect(state.requests).toBe(0);
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.locator('.youtube-error')).toHaveText('This video is not publicly available.');
  await expect(page.locator('.tempo-track')).toHaveCount(0);
});

test('switching tools aborts a pending import and ignores late audio', async ({ page }) => {
  const state = await importerFixture(page, 'slow');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect.poll(() => state.requests).toBe(1);
  await page.getByRole('button', { name: 'Stem Splitter', exact: true }).click();
  await expect.poll(() => state.settled).toBe(true);
  await expect(page.getByRole('heading', { name: 'Stem splitter.' })).toBeVisible();
  await expect(page.locator('.source-card')).toHaveCount(0);
});

test('loads a link from the hero into Karaoke BGM without pairing or opening another tab', async ({ page }) => {
  await importerFixture(page, 'success', true);
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page).toHaveURL(/#vocals$/);
  await expect(page.locator('.uploaded-audio')).toContainText('Imported test tone.mp3');
  await expect(page.getByRole('button', { name: 'Remove vocals', exact: true })).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
});

test('an older static deployment produces a useful error and permits retry', async ({ page }) => {
  await importerFixture(page);
  await page.route('**/api/youtube/import', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stemify</title>' }));
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(page.getByRole('button', { name: 'Import audio', exact: true })).toBeEnabled();
});

test('explains provider rate limits without requiring an account or helper', async ({ page }) => {
  await importerFixture(page);
  await page.route('**/api/youtube/import', route => route.fulfill({ status: 429, json: { error: 'The audio service is busy.' }, headers: { 'Retry-After': '600' } }));
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Try again in 600 seconds.');
  await expect(page.getByRole('button', { name: 'Import audio', exact: true })).toBeEnabled();
});

test('downloads the retrieved MP3 and then imports it without another provider request', async ({ page }) => {
  const state = await importerFixture(page);
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Imported test tone.mp3');
  const saved = await readFile((await download.path())!);
  const metadata = await parseBuffer(saved, 'audio/mpeg');
  expect(metadata.common.picture?.[0].data).toEqual(new Uint8Array(await readFile('tests/fixtures/thumbnail.jpg')));
  await expect(page.locator('.tempo-track')).toHaveCount(0);
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.locator('.tempo-track strong')).toHaveText('Imported test tone.mp3');
  expect(state.requests).toBe(1);
  const original = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original audio', exact: true }).click();
  expect(await readFile((await (await original).path())!)).toEqual(saved);
  expect(state.requests).toBe(1);
});

test.describe('Android production bundle', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7'];
  test.use(phone);
  test('phone imports MP3 after startup without fetching a lazy format parser', async ({ page }) => {
    test.skip(process.env.STEMIFY_TEST_PREVIEW !== '1', 'Checks the production bundle.');
    const requests: string[] = [];
    await page.route(/\/assets\/[^/]*Parser[^/]*\.js/, route => { requests.push(route.request().url()); return route.abort(); });
    await importerFixture(page);
    await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
    await page.getByRole('button', { name: 'Import audio', exact: true }).click();
    await expect(page.locator('.tempo-track strong')).toHaveText('Imported test tone.mp3', { timeout: 15000 });
    await expect(page.getByLabel('Original BPM')).toBeEnabled({ timeout: 15000 });
    expect(requests).toEqual([]);
  });
});

test('accepts a video near the ten-minute boundary and keeps downloader controls within phone width', async ({ page }) => {
  await importerFixture(page, 'success', true);
  const audio = await readFile('tests/fixtures/tone.mp3');
  await page.route('**/api/youtube/import', route => route.fulfill({ body: audio, headers: { 'Content-Type': 'audio/mpeg', 'X-Audio-Title': 'Long%20public%20video', 'X-Audio-Duration': '599.9' } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  expect((await downloading).suggestedFilename()).toBe('Long public video.mp3');
  await expect(page.locator('.youtube-error')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
