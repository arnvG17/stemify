import { chromium } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
await mkdir('experiments/results', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
  const errors = [], base = process.env.AUDIO_LAB_BASE_URL ?? 'http://127.0.0.1:5173/';
  page.setDefaultTimeout(30_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text().slice(0, 500)); });
  const response = await page.goto(base + '#tempo');
  console.log('ISOLATED:', await page.evaluate(() => crossOriginIsolated));
  if (!await page.evaluate(() => crossOriginIsolated)) throw new Error('Missing isolation headers.');
  await page.getByLabel('Choose audio file').setInputFiles('tests/fixtures/tone.mp3');
  await page.getByLabel('Original BPM').fill('100');
  await page.getByLabel('Target BPM').fill('125');
  await page.getByRole('button', { name: 'Raise pitch' }).click();
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('mp3');
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download full track', exact: true }).click();
  const download = await event, bytes = await readFile(await download.path());
  if (bytes.length < 1000 || !download.suggestedFilename().endsWith('.mp3')) throw new Error('MP3 export failed.');
  const decoded = await page.evaluate(async bytes => {
    const context = new OfflineAudioContext(2, 1, 44100), result = await context.decodeAudioData(new Uint8Array(bytes).buffer);
    return { duration: result.duration, sampleRate: result.sampleRate };
  }, [...bytes]);
  if (decoded.duration < 1.6 || decoded.duration > 1.75 || decoded.sampleRate !== 44100) throw new Error('Incorrect transformed MP3.');
  await page.screenshot({ path: 'experiments/results/processed.png', fullPage: true });
  console.log(JSON.stringify({ stage: 'passed', base, decoded, csp: !!response.headers()['content-security-policy'], errors }));
  if (errors.length) throw new Error(JSON.stringify(errors));
} finally { await browser.close(); }
