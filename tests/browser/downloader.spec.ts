import { test, expect, devices } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseBuffer } from 'music-metadata';
import { VIDEO_SOURCE, videoLookupFixture } from './video-fixture';

test.describe('Android YouTube downloads', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7'];
  test.use(phone);
  const url = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
  });
  test('recovers once from temporary unavailability and saves the full MP3', async ({ page }) => {
    const bytes = await readFile('tests/fixtures/tone.mp3');
    const requests: unknown[] = [];
    await page.route('**/api/youtube/import', async route => {
      requests.push(route.request().postDataJSON());
      expect(new URL(route.request().url()).origin).toBe(new URL(page.url()).origin);
      if (requests.length === 1) return route.fulfill({ status: 503, json: { error: 'YouTube import is temporarily unavailable.' } });
      await route.fulfill({ body: bytes, contentType: 'audio/mpeg', headers: { 'X-Audio-Duration': '2', 'X-Audio-Title': 'Android' } });
    });
    await page.goto('/#yt-mp3');
    await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw?si=shared');
    await page.getByRole('button', { name: 'Download MP3', exact: true }).tap();
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save MP3', exact: true }).tap();
    const file = await saving;
    expect(file.suggestedFilename()).toBe('Android.mp3');
    expect(await readFile((await file.path())!)).toEqual(bytes);
    expect(requests).toEqual([{ url }, { url, encoding: 'mp3' }]);
  });
  test('recovers through the browser when both MP3 services are unavailable', async ({ page }) => {
    const bytes = await readFile('tests/fixtures/tone.mp3');
    await videoLookupFixture(page);
    const requests: unknown[] = [];
    await page.route('**/api/youtube/import', async route => {
      requests.push(route.request().postDataJSON());
      if (requests.length < 3) return route.fulfill({ status: 503 });
      await route.fulfill({ body: bytes, contentType: 'audio/mpeg', headers: { 'X-Audio-Duration': '2' } });
    });
    await page.goto('/#yt-mp3');
    await page.getByLabel('YouTube video link').fill(url);
    await page.getByRole('button', { name: 'Download MP3', exact: true }).tap();
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save MP3', exact: true }).tap();
    expect(await readFile((await (await saving).path())!)).toEqual(bytes);
    expect(requests).toEqual([{ url }, { url, encoding: 'mp3' }, { url, ...VIDEO_SOURCE, browserRetry: true }]);
  });
  for (const status of [429, 422, 503, 200]) test('does not save invalid media or retry a restriction ' + status, async ({ page }) => {
    let calls = 0;
    await page.route('**/api/youtube/import', async route => {
      calls++;
      if (status === 200) return route.fulfill({ body: 'incomplete', contentType: 'audio/mpeg', headers: { 'X-Audio-Duration': '40' } });
      await route.fulfill({ status, json: { error: 'Not available' }, headers: status === 503 ? { 'Retry-After': '60' } : {} });
    });
    await page.goto('/#yt-mp3');
    await page.getByLabel('YouTube video link').fill(url);
    await page.getByRole('button', { name: 'Download MP3', exact: true }).tap();
    await expect(page.getByRole('alert')).toContainText(status === 200 ? 'incomplete' : 'Not available');
    await expect(page.getByRole('button', { name: 'Save MP3', exact: true })).toHaveCount(0);
    expect(calls).toBe(1);
  });
  test('recovers from an unavailable MP4 lookup and saves both tracks', async ({ page }) => {
    const bytes = await readFile('tests/fixtures/video.mp4');
    await videoLookupFixture(page);
    const requests: unknown[] = [];
    await page.route('**/api/youtube/video', async route => {
      requests.push(route.request().postDataJSON());
      if (requests.length === 1) return route.fulfill({ status: 502 });
      await route.fulfill({ body: bytes, contentType: 'video/mp4' });
    });
    await page.goto('/#yt-mp4');
    await page.getByLabel('YouTube video link').fill(url);
    await page.getByRole('button', { name: 'Download MP4', exact: true }).tap();
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save MP4', exact: true }).tap();
    expect(await readFile((await (await saving).path())!)).toEqual(bytes);
    expect(requests).toEqual([{ url }, { url, ...VIDEO_SOURCE }]);
  });
});

test.describe('mobile MP3 saving', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['iPhone 13'];
  test.use(phone);

  const supportsLocalConversion = (page: import('@playwright/test').Page) => page.evaluate(() =>
    ('OfflineAudioContext' in window && typeof window.OfflineAudioContext !== 'undefined' ||
      typeof (window as Window & { webkitOfflineAudioContext?: unknown }).webkitOfflineAudioContext !== 'undefined') &&
    typeof Worker !== 'undefined' && typeof WritableStream !== 'undefined');

  test('converts compatible audio on older phone browsers and saves on a fresh tap', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(AbortSignal, 'any', { value: undefined });
      Object.defineProperty(AbortSignal, 'timeout', { value: undefined });
      Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', { value: undefined });
      const canPlayType = HTMLMediaElement.prototype.canPlayType;
      HTMLMediaElement.prototype.canPlayType = function (type) { return type.includes('webm') ? '' : canPlayType.call(this, type); };
    });
    const bytes = await readFile('tests/fixtures/video-audio.m4a');
    const fallback = await readFile('tests/fixtures/tone.mp3');
    let local = false;
    const aac = 'https://video.example.googlevideo.com/videoplayback?mime=audio%2Fmp4&itag=140';
    const opus = 'https://video.example.googlevideo.com/videoplayback?mime=audio%2Fwebm&itag=251';
    let lookups = 0, transfers = 0, downloads = 0;
    page.on('download', () => downloads++);
    await page.route('https://prexzyapis.com/download/ytdlv8?*', route => {
      lookups++;
      return route.fulfill({ json: { status: true, data: { title: 'Phone demo', downloads: [{ type: 'audio', url: opus }, { type: 'audio', url: aac }] } }, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.route('**/api/youtube/import', route => {
      transfers++;
      if (!local) {
        expect(route.request().postDataJSON().encoding).toBe('mp3');
        return route.fulfill({ body: fallback, contentType: 'audio/mpeg', headers: { 'X-Audio-Duration': '2', 'X-Audio-Title': 'Phone%20demo' } });
      }
      expect(route.request().postDataJSON().mediaUrl).toBe(aac);
      return route.fulfill({ body: bytes, headers: { 'Content-Type': 'audio/mp4', 'X-Audio-Title': 'Phone%20demo', 'X-Audio-Bytes': String(bytes.length) } });
    });
    await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
    await page.goto('/#yt-mp3');
    local = await supportsLocalConversion(page);
    await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
    await page.getByRole('button', { name: 'Download MP3', exact: true }).tap();
    await expect(page.locator('.downloader-status')).toContainText('Tap Save MP3');
    expect(downloads).toBe(0);
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save MP3', exact: true }).tap();
    const download = await saving;
    expect(download.suggestedFilename()).toBe('Phone demo.mp3');
    const metadata = await parseBuffer(await readFile((await download.path())!), 'audio/mpeg');
    expect(metadata.format.codec).toContain('MPEG');
    expect(metadata.format.duration).toBeGreaterThan(0);
    expect(lookups).toBe(local ? 1 : 0); expect(transfers).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  for (const missingDecoder of [false, true]) test(`saves an MP3 and imports into Karaoke when the phone ${missingDecoder ? 'has no audio decoder' : 'blocks the browser lookup'}`, async ({ page }) => {
    if (missingDecoder) await page.addInitScript(() => {
      Object.defineProperty(window, 'OfflineAudioContext', { value: undefined });
      Object.defineProperty(window, 'webkitOfflineAudioContext', { value: undefined });
    });
    const audio = await readFile('tests/fixtures/tone.mp3');
    let local = false, transfers = 0;
    await page.route('https://prexzyapis.com/download/ytdlv8?*', route => route.abort('blockedbyclient'));
    await page.route('**/api/youtube/thumbnail?*', route => route.fulfill({ status: 404 }));
    await page.route('**/api/youtube/import', route => {
      transfers++;
      expect(route.request().postDataJSON()).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', ...(local ? {} : { encoding: 'mp3' }) });
      return route.fulfill({ body: audio, headers: {
        'Content-Type': 'audio/mpeg', 'X-Audio-Title': 'Phone%20audio',
        'X-Audio-Duration': '2', 'X-Audio-Bytes': String(audio.length),
      } });
    });
    const url = 'https://m.youtube.com/watch?v=jNQXAC9IVRw';
    await page.goto('/studio#yt-mp3');
    local = await supportsLocalConversion(page);
    if (missingDecoder) expect(local).toBe(false);
    await page.getByLabel('YouTube video link').fill(url);
    await page.getByRole('button', { name: 'Download MP3', exact: true }).tap();
    await expect(page.locator('.downloader-status')).toContainText('Tap Save MP3');
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save MP3', exact: true }).tap();
    const download = await saved;
    expect(download.suggestedFilename()).toBe('Phone audio.mp3');
    expect(await readFile((await download.path())!)).toEqual(audio);

    await page.goto('/studio#vocals');
    await page.getByRole('button', { name: 'YouTube link', exact: true }).tap();
    await page.getByLabel('YouTube video link').fill(url);
    await page.getByRole('button', { name: 'Import audio', exact: true }).tap();
    await expect(page.locator('.uploaded-audio')).toContainText('Phone audio.mp3');
    await expect(page.getByRole('button', { name: 'Remove vocals', exact: true })).toBeEnabled();
    expect(transfers).toBe(2);
  });
});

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
    const tool = { name: `YT → ${format}`, exact: true };
    await page.getByRole('navigation', { name: 'Audio tools', exact: true }).getByRole('button', tool)
      .or(page.getByRole('navigation', { name: 'Quick access to audio tools' }).getByRole('link', tool)).click();
    await expect(page).toHaveURL(new RegExp('#yt-' + format.toLowerCase() + '$'));
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => localStorage.setItem('stemify-theme', theme), theme);
      await page.reload();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect(page.getByRole('button', { name: `Download ${format}`, exact: true })).toBeVisible();
        if (width === 1440) {
          const heading = page.locator('.page-heading h1');
          await expect(heading).toHaveCSS('font-size', theme === 'light' ? '83.52px' : '108px');
          await expect(heading).toHaveCSS('font-weight', theme === 'light' ? '600' : '900');
          if (theme === 'light') await expect(heading.locator('em')).toHaveCSS('font-family', /Instrument Serif/);
        }
      }
    }
  }
  await page.goBack();
  await expect(page).toHaveURL(/#yt-mp3$/);
  await expect(page.getByRole('button', { name: 'Download MP3', exact: true })).toBeVisible();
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
