import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseBuffer } from 'music-metadata';
import { VIDEO_SOURCE, videoLookupFixture } from './video-fixture';

for (const kind of ['audio/mp4', 'video/mp4'] as const) {
  test(`downloads and converts ${kind} to MP3 in one click without Samplecut or artwork`, async ({ page }) => {
    const audio = kind === 'audio/mp4';
    const source = audio ? { mediaUrl: 'https://video.example.googlevideo.com/videoplayback?mime=audio%2Fmp4&itag=140', title: 'Local demo' } : VIDEO_SOURCE;
    const bytes = await readFile(`tests/fixtures/${audio ? 'video-audio.m4a' : 'video.mp4'}`);
    let providerCalls = 0, transferCalls = 0;
    await page.route('https://prexzyapis.com/download/ytdlv8?*', route => {
      providerCalls++;
      expect(route.request().headers().authorization).toBeUndefined();
      return route.fulfill({ json: { status: true, data: { title: source.title, downloads: [{ type: audio ? 'audio' : 'video', url: source.mediaUrl }] } }, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.route('**/api/youtube/import', route => {
      transferCalls++;
      expect(route.request().postDataJSON()).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', ...source });
      return route.fulfill({ body: bytes, headers: { 'Content-Type': kind, 'X-Audio-Title': 'Local%20demo', 'X-Audio-Bytes': String(bytes.length) } });
    });
    await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
    await page.goto('/#yt-mp3');
    await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
    const download = await saving;
    expect(download.suggestedFilename()).toBe('Local demo.mp3');
    const metadata = await parseBuffer(await readFile((await download.path())!), 'audio/mpeg');
    expect(metadata.format.codec).toContain('MPEG');
    expect(metadata.format.duration).toBeGreaterThan(0);
    await expect(page.getByRole('status')).toContainText('download has started');
    expect(providerCalls).toBe(1); expect(transferCalls).toBe(1);
  });
}

test('both downloader tabs have their own routes and fit phone and desktop layouts in both themes', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#home');
  await page.getByRole('region', { name: 'YouTube download tools' }).getByRole('button', { name: /YT → MP3/ }).click();
  await expect(page).toHaveURL(/#yt-mp3$/);
  await expect(page.getByRole('heading', { name: 'YT → MP3.' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button')).toHaveCount(5);
  await expect(page.getByRole('region', { name: 'Device processing check' })).toHaveCount(0);
  for (const format of ['MP3', 'MP4']) {
    await page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button', { name: `YT → ${format}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: `YT → ${format}.` })).toBeVisible();
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => localStorage.setItem('stemify-theme', theme), theme);
      await page.reload();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect(page.getByRole('button', { name: `Download ${format}`, exact: true })).toBeVisible();
      }
    }
  }
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'YT → MP3.' })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const format of ['mp3', 'mp4'] as const) {
  test(`saves the exact ${format.toUpperCase()} file and saves again without another provider call`, async ({ page }) => {
    const bytes = await readFile(`tests/fixtures/${format === 'mp3' ? 'tone.mp3' : 'video.mp4'}`);
    if (format === 'mp3' && process.env.STEMIFY_TEST_PREVIEW === '1') {
      await page.route(/\/assets\/[^/]*Parser[^/]*\.js/, route => route.abort());
    }
    await videoLookupFixture(page);
    const thumbnail = await readFile('tests/fixtures/thumbnail.jpg');
    await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ body: thumbnail, contentType: 'image/jpeg' }));
    let calls = 0;
    await page.route(`**/api/youtube/${format === 'mp3' ? 'import' : 'video'}`, async route => {
      calls++;
      expect(route.request().postDataJSON()).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', ...VIDEO_SOURCE });
      await route.fulfill({ body: bytes, headers: { 'Content-Type': format === 'mp3' ? 'audio/mpeg' : 'video/mp4', 'X-Audio-Title': 'Test%20download', 'X-Audio-Duration': '1', 'X-Audio-Bytes': String(bytes.length) } });
    });
    await page.goto(`/#yt-${format}`);
    await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw?t=4');
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format.toUpperCase()}`, exact: true }).click();
    const download = await saving;
    expect(download.suggestedFilename()).toBe(`Test download.${format}`);
    const saved = await readFile((await download.path())!);
    if (format === 'mp3') {
      const metadata = await parseBuffer(saved, 'audio/mpeg');
      expect(metadata.common.picture?.[0].data).toEqual(new Uint8Array(thumbnail));
      expect(metadata.common.picture?.[0].format).toBe('image/jpeg');
      expect(metadata.common.title).toBe('Test download');
      const sameAudio = await page.evaluate(async ({ original, tagged }) => {
        const context = new AudioContext();
        try {
          const decode = (data: string) => context.decodeAudioData(Uint8Array.from(atob(data), char => char.charCodeAt(0)).buffer);
          const [before, after] = await Promise.all([decode(original), decode(tagged)]);
          if (before.length !== after.length || before.numberOfChannels !== after.numberOfChannels || before.sampleRate !== after.sampleRate) return false;
          for (let channel = 0; channel < before.numberOfChannels; channel++) {
            const left = before.getChannelData(channel), right = after.getChannelData(channel);
            for (let sample = 0; sample < left.length; sample++) if (left[sample] !== right[sample]) return false;
          }
          return true;
        } finally { await context.close(); }
      }, { original: bytes.toString('base64'), tagged: saved.toString('base64') });
      expect(sameAudio).toBe(true);
      await expect(page.getByRole('img', { name: 'YouTube video thumbnail' })).toBeVisible();
      expect(await page.getByRole('img', { name: 'YouTube video thumbnail' }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(480);
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } else {
      expect(saved).toEqual(bytes);
      const metadata = await parseBuffer(saved, 'video/mp4');
      expect(metadata.format.numberOfChannels).toBeGreaterThan(0);
      expect(metadata.format.trackInfo?.some(track => track.codecName === '<avc1>')).toBe(true);
    }
    await expect(page.getByRole('status')).toContainText('download has started');
    const savingAgain = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save again', exact: true }).click();
    expect(await readFile((await (await savingAgain).path())!)).toEqual(saved);
    expect(calls).toBe(1);
    await expect(page.locator('.mixer-card, .operation-card, .device-check')).toHaveCount(0);
  });
}

test('invalid links make no request, upstream errors allow retry, and navigation cancels late video downloads', async ({ page }) => {
  await videoLookupFixture(page);
  let calls = 0, finished = false;
  const bytes = await readFile('tests/fixtures/video.mp4');
  await page.route('**/api/youtube/video', async route => {
    calls++;
    if (calls === 1) await route.fulfill({ status: 503, json: { error: 'The video provider is temporarily unavailable.' } });
    else {
      await new Promise(resolve => setTimeout(resolve, 1000));
      await route.fulfill({ body: bytes, headers: { 'Content-Type': 'video/mp4', 'X-Audio-Title': 'Late%20video' } }).catch(() => {});
      finished = true;
    }
  });
  await page.goto('/#yt-mp4');
  await page.getByLabel('YouTube video link').fill('https://untrusted.example/video');
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('one YouTube video'); expect(calls).toBe(0);
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(page.getByRole('button', { name: 'Download MP4', exact: true })).toBeEnabled();
  let downloads = 0; page.on('download', () => downloads++);
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect.poll(() => calls).toBe(2);
  await page.getByRole('button', { name: 'YT → MP3', exact: true }).click();
  await expect.poll(() => finished).toBe(true);
  await expect(page.getByRole('heading', { name: 'YT → MP3.' })).toBeVisible();
  expect(downloads).toBe(0);
});

test('rejects a silent MP4 instead of starting an incomplete download', async ({ page }) => {
  await videoLookupFixture(page);
  const bytes = await readFile('tests/fixtures/video-only.mp4');
  await page.route('**/api/youtube/video', route => route.fulfill({ body: bytes, headers: { 'Content-Type': 'video/mp4', 'X-Audio-Title': 'Silent%20video', 'X-Audio-Bytes': String(bytes.length) } }));
  let downloads = 0; page.on('download', () => downloads++);
  await page.goto('/#yt-mp4');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('missing video or audio');
  await expect(page.getByRole('button', { name: 'Download MP4', exact: true })).toBeEnabled();
  expect(downloads).toBe(0);
});
