// Real >60-second inference with phone policy signals in desktop Chrome.
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { wavHeader, interleave } from '../src/export/wav.ts';

const base = process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:5193/';
const seconds = 90, rate = 8000, samples = seconds * rate;
const channels = [440, 330].map(frequency => Float32Array.from({ length: samples }, (_, i) => 0.2 * Math.sin(2 * Math.PI * frequency * i / rate)));
const file = { name: 'Long mobile check.wav', mimeType: 'audio/wav', buffer: Buffer.concat([Buffer.from(wavHeader(samples, 2, rate)), Buffer.from(interleave(channels, 0, samples))]) };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 4 }));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('crash', () => console.log('The browser renderer crashed during the check.'));
  await page.goto(base + '#stems');
  await page.getByLabel('Processing mode', { exact: true }).selectOption('webgpu');
  await page.getByRole('region', { name: 'Device processing check' }).getByText('10 minutes', { exact: true }).waitFor();
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(file);
  const started = Date.now();
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  const timer = setInterval(async () => { try { console.log((await page.getByRole('status', { name: 'Processing status' }).innerText({ timeout: 1000 })).replace(/\s+/g, ' ')); } catch {} }, 10000);
  try { await page.waitForFunction(() => document.querySelector('.mixer-card, .notice[role=alert]'), null, { timeout: 360_000 }); }
  finally { clearInterval(timer); }
  if (await page.locator('.notice[role=alert]').count()) throw new Error(await page.locator('.notice[role=alert]').innerText());
  const mixer = page.locator('.mixer-card');
  const processedSamples = Number(await mixer.getAttribute('data-sample-count'));
  if (processedSamples !== seconds * 44100) throw new Error('The full recording was not processed.');
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Vocals', exact: true }).click();
  const bytes = await readFile(await (await event).path());
  if (bytes.readUInt32LE(46) !== processedSamples) throw new Error('The downloaded stem is truncated.');
  for (let offset = 58; offset + 4 <= bytes.length; offset += 1024) if (!Number.isFinite(bytes.readFloatLE(offset))) throw new Error('The stem contains non-finite samples.');
  const report = { base, seconds, processedSamples, bytes: bytes.length, elapsedMs: Date.now() - started, metrics: JSON.parse(await mixer.getAttribute('data-metrics')), errors, physicalPhone: false };
  await writeFile('experiments/results/long-mobile.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length) throw new Error('The browser reported errors.');
} finally { await browser.close(); }
