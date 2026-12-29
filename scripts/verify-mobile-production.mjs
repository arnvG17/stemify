// This check uses a short public speech clip and the repository's test tone.
// All saved files are temporary Playwright downloads, never uploaded as artifacts.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
import { parseBuffer } from 'music-metadata';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { defaultBrowserType: _, ...pixel } = devices['Pixel 7'];
const sites = ['https://stemify.arnv.in', 'https://stemify.kriv.workers.dev'];
const failures = [];
async function check(site, name, run) {
  const context = await browser.newContext({ ...pixel, acceptDownloads: true });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 4 }));
    page.setDefaultTimeout(30000);
    await run(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    console.log('Passed', site, name);
  } catch (error) {
    failures.push(site + ' ' + name);
    console.error('Failed', site, name, error.message.split('\n')[0]);
  } finally { await context.close(); }
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function save(page, label) {
  const action = button(page, label);
  const error = page.getByRole('alert').filter({ visible: true });
  await action.or(error).first().waitFor({ timeout: 150000 });
  if (await error.count()) throw new Error(await error.first().innerText());
  const [file] = await Promise.all([page.waitForEvent('download'), action.tap()]);
  return readFile(await file.path());
}
try {
  for (const site of sites) {
    for (const format of ['MP3', 'MP4']) await check(site, format, async page => {
      await page.goto(site + '/#yt-' + format.toLowerCase());
      await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
      await button(page, 'Download ' + format).tap();
      const data = await save(page, 'Save ' + format);
      const { format: meta } = await parseBuffer(data, format === 'MP3' ? 'audio/mpeg' : 'video/mp4', { duration: true });
      assert.ok(meta.duration > 18 && meta.duration < 21 && meta.sampleRate > 0 && meta.numberOfChannels > 0);
      if (format === 'MP4') assert.ok(meta.trackInfo?.some(t => /^<avc[13]>$/.test(t.codecName || '')));
      else assert.ok(meta.codec?.includes('MPEG'));
      console.log(format, data.length, 'bytes', meta.duration, 'seconds');
    });
    await check(site, 'Karaoke', async page => {
      await page.goto(site + '/#vocals');
      await page.getByLabel('Choose audio file', { exact: true }).setInputFiles('tests/fixtures/tone.mp3');
      await button(page, 'Remove vocals').tap();
      await button(page, 'Instrumental WAV').tap({ timeout: 120000 });
      const data = await save(page, 'Save WAV');
      assert.equal(data.toString('ascii', 0, 4), 'RIFF');
      assert.equal(data.readUInt32LE(24), 44100);
      assert.ok(data.length > 10000);
      console.log('Instrumental', data.length, 'bytes, 44100 Hz');
    });
  }
} finally { await browser.close(); }
assert.deepEqual(failures, []);
