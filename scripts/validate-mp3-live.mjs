// Real MP3 downloads and audio import in Chrome with Android browser settings.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
import { expect } from '@playwright/test';
import { parseBuffer } from 'music-metadata';

const sites = process.argv.slice(2);
if (!sites.length) sites.push('https://stemify.arnv.in', 'https://stemify.kriv.workers.dev');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const base of sites) {
    const { defaultBrowserType: _browserType, ...phone } = devices['Pixel 7'];
    const context = await browser.newContext({ ...phone, acceptDownloads: true });
    const page = await context.newPage(), errors = [], parserRequests = [], downloads = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/\/assets\/[^/]*Parser[^/]*\.js/, route => {
      parserRequests.push(route.request().url()); return route.abort();
    });
    let providerRequests = 0;
    page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/youtube/import') providerRequests++; });
    for (const section of ['yt-mp3', 'tempo']) {
      console.log(`${base}: checking ${section}`);
      await page.goto(`${base}/#${section}`);
      if (section === 'tempo') await page.getByRole('button', { name: 'YouTube link', exact: true }).click();
      await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
      const image = page.getByRole('img', { name: 'YouTube video thumbnail', exact: true });
      await image.waitFor();
      await page.waitForFunction(() => document.querySelector('img[alt="YouTube video thumbnail"]')?.naturalWidth > 0);
      const save = page.getByRole('button', { name: 'Save MP3', exact: true });
      const failure = page.locator('.youtube-error').waitFor({ timeout: 240_000 }).then(async () => ({ error: await page.locator('.youtube-error').innerText() }));
      await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
      const outcome = await Promise.race([save.waitFor({ timeout: 240_000 }).then(() => ({})), failure]);
      if (outcome.error) throw new Error(outcome.error);
      const [download] = await Promise.all([page.waitForEvent('download'), save.tap()]);
      const bytes = await readFile(await download.path());
      const metadata = await parseBuffer(bytes, 'audio/mpeg');
      const picture = metadata.common.picture?.find(item => item.type === 'Cover (front)');
      assert.equal(picture?.format, 'image/jpeg');
      assert.ok(metadata.format.duration > 18 && metadata.format.duration < 21);
      const thumbnail = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch('/api/youtube/thumbnail?id=jNQXAC9IVRw')).arrayBuffer())));
      assert.deepEqual(picture.data, Uint8Array.from(thumbnail));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      downloads.push({ section, filename: download.suggestedFilename(), bytes: bytes.length, coverBytes: picture.data.length, duration: metadata.format.duration });
      if (section === 'tempo') {
        const beforeImport = providerRequests;
        await page.getByRole('button', { name: 'Import audio', exact: true }).click();
        await page.locator('.tempo-track strong').waitFor({ timeout: 30_000 });
        assert.equal(providerRequests, beforeImport, 'Import must reuse the saved MP3.');
        await expect(page.getByLabel('Original BPM')).toBeEnabled({ timeout: 30_000 });
        assert.equal(await page.locator('.notice[role=alert]').count(), 0);
      }
    }
    assert.ok(providerRequests >= 2 && providerRequests <= 6, 'Bound provider attempts per link.');
    assert.deepEqual(parserRequests, []);
    assert.deepEqual(errors, []);
    const report = { base, downloads, providerRequests, parserRequests, errors, phoneImportPassed: true, physicalPhone: false };
    await mkdir('experiments/results', { recursive: true });
    await writeFile(`experiments/results/mp3-${new URL(base).hostname}.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    await context.close();
  }
} finally { await browser.close(); }
