import { test, expect, devices } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseBuffer } from 'music-metadata';
import { separationFixture, song } from './fixtures';
import { videoLookupFixture } from './video-fixture';

declare global { interface Window { phonePolls: number } }

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent });

test('uses native phone scrolling and accessible URL controls in portrait and landscape', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/\blenis\b/);
  for (const width of [320, 390, 844]) {
    await page.setViewportSize({ width, height: width > 800 ? 390 : 844 });
    await page.goto('/#yt-mp3');
    const input = page.getByLabel('YouTube video link');
    await expect(input).toHaveAttribute('inputmode', 'url');
    expect(await input.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    expect(await input.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  }
  expect(errors).toEqual([]);
});

test('shows a static walkthrough poster while mobile data saver is enabled', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: Object.assign(new EventTarget(), { saveData: true, effectiveType: '4g' }) }));
  const requests: string[] = []; page.on('request', request => { if (request.resourceType() === 'media' && request.url().includes('karaoke-walkthrough') && /\.(mp4|webm)(?:\?|$)/.test(request.url())) requests.push(request.url()); });
  await page.goto('/');
  const video = page.getByRole('region', { name: 'Karaoke walkthrough' }).locator('video');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.locator('.laptop').evaluate(el => (el as HTMLElement).style.getPropertyValue('--reveal'))).toBe('1');
  expect(await video.evaluate(el => (el as HTMLVideoElement).paused)).toBe(true);
  expect(requests).toEqual([]);
  await expect(page.getByRole('region', { name: 'Karaoke walkthrough' }).getByRole('button')).toHaveCount(0);
  expect(await video.evaluate(el => (el as HTMLVideoElement).currentTime)).toBe(0);
});

test('plays and seeks phone stems with compact waveforms and no paused polling', async ({ page }) => {
  await page.addInitScript(() => {
    const repeat = window.setInterval.bind(window);
    window.phonePolls = 0;
    window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => repeat(() => {
      if (timeout === 100 || timeout === 60) window.phonePolls++;
      if (typeof handler === 'function') handler(...args);
    }, timeout)) as typeof window.setInterval;
    Object.defineProperty(navigator, 'deviceMemory', { value: 4 });
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
  });
  await separationFixture(page);
  await page.goto('/#stems');
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song(8));
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Stem mixer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play audio', exact: true })).toBeEnabled();
  expect(await page.locator('.stem-lanes .waveform *').count()).toBeLessThan(40);
  const polls = () => page.evaluate(() => window.phonePolls);
  const idle = await polls(); await page.waitForTimeout(300); expect(await polls()).toBe(idle);
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await expect.poll(() => page.getByLabel('Playback position').inputValue().then(Number)).toBeGreaterThan(.1);
  const firstWaveform = page.getByRole('slider', { name: 'Seek audio' }).first();
  await firstWaveform.tap({ position: { x: 150, y: 30 } });
  expect(Number(await page.getByLabel('Playback position').inputValue())).toBeGreaterThan(1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const hidden = await polls(); await page.waitForTimeout(300); expect(await polls()).toBe(hidden);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden'); document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(polls).toBeGreaterThan(hidden);
  await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
  const paused = await polls(); await page.waitForTimeout(300); expect(await polls()).toBe(paused);
  const mute = page.getByRole('button', { name: 'Mute Vocals', exact: true });
  expect(await mute.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await mute.tap(); await expect(mute).toHaveAttribute('aria-pressed', 'true');
});

test('downloads with cover art, retries truncated transfers and retrieves a changed link', async ({ page }) => {
  // Both the first request and its one automatic retry are truncated.
  await videoLookupFixture(page);
  let downloads = 0;
  page.on('download', () => downloads++);
  const audio = await readFile('tests/fixtures/tone.mp3'), thumbnail = await readFile('tests/fixtures/thumbnail.jpg');
  let requests = 0;
  await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ body: thumbnail, contentType: 'image/jpeg' }));
  await page.route('**/api/youtube/import', route => {
    requests++;
    expect(route.request().postDataJSON().browserRetry === true).toBe(requests === 2);
    return route.fulfill({ body: audio, headers: { 'Content-Type': 'audio/mpeg', 'X-Audio-Title': 'Phone%20download', 'X-Audio-Duration': '2', 'X-Audio-Bytes': String(audio.length + (requests <= 2 ? 1 : 0)) } });
  });
  await page.goto('/#yt-mp3');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('stopped early');
  expect(requests).toBe(2);
  expect(downloads).toBe(0);
  for (const link of ['https://youtu.be/jNQXAC9IVRw', 'https://youtu.be/YE7VzlLtp-4']) {
    await page.getByLabel('YouTube video link').fill(link);
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
    const downloaded = await saving;
    const metadata = await parseBuffer(await readFile((await downloaded.path())!), 'audio/mpeg');
    expect(metadata.common.picture?.[0].data).toEqual(new Uint8Array(thumbnail));
  }
  expect(requests).toBe(4);
  expect(downloads).toBe(2);
});
