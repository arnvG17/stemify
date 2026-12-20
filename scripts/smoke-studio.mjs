// Real WebGPU smoke test using generated audio only. Run with npm run dev active.
import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { wavHeader, interleave } from '../src/export/wav.ts';
import { MODELS } from '../src/models/registry.ts';

const sampleRate = 44100, samples = sampleRate * 6;
const channels = [0, 1].map(channel => Float32Array.from({ length: samples }, (_, i) => {
  const t = i / sampleRate, beat = t % 0.5;
  return 0.12 * Math.sin(2 * Math.PI * (channel ? 330 : 440) * t) + 0.08 * Math.sin(2 * Math.PI * 80 * t) + (beat < 0.03 ? 0.12 * Math.sin(2 * Math.PI * 140 * beat) * Math.exp(-beat * 120) : 0);
}));
const input = { name: 'GPU studio smoke.wav', mimeType: 'audio/wav', buffer: Buffer.concat([Buffer.from(wavHeader(samples, 2, sampleRate)), Buffer.from(interleave(channels, 0, samples))]) };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = [], base = process.env.AUDIO_LAB_BASE_URL ?? 'http://127.0.0.1:5173/';
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 }, acceptDownloads: true });
  page.setDefaultTimeout(360_000);
  page.on('dialog', dialog => dialog.accept());
  const errors = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url()); });
  for (const tool of ['stems', 'vocals']) {
    await page.goto(base + '?smoke=' + Date.now() + '#' + tool);
    await page.getByLabel('Choose audio file').setInputFiles(input);
    const started = Date.now(); await page.getByRole('button', { name: tool === 'stems' ? 'Create stems' : 'Remove vocals', exact: true }).click();
    while (!await page.getByRole('region', { name: 'Stem mixer' }).count()) {
      if (await page.getByRole('alert').count()) throw new Error(await page.getByRole('alert').innerText());
      if (Date.now() - started > 360_000) throw new Error('WebGPU smoke exceeded six minutes.');
      console.log(tool + ': ' + (await page.getByRole('status', { name: 'Processing status' }).innerText()).replace(/\s+/g, ' '));
      await page.waitForTimeout(5000);
    }
    const mixer = page.getByRole('region', { name: 'Stem mixer' });
    const metrics = JSON.parse(await mixer.getAttribute('data-metrics'));
    if (metrics.profile !== (tool === 'vocals' ? MODELS.vocals.id : 'htdemucs-webgpu-25-v1') || metrics.modelSha256 !== MODELS[tool].sha256 || metrics.overlap !== 0.25) throw new Error('Separation profile changed.');
    if (Number(await mixer.getAttribute('data-sample-count')) !== samples || Number(await mixer.getAttribute('data-sample-rate')) !== sampleRate) throw new Error('Invalid result alignment.');
    const names = tool === 'stems' ? ['Vocals', 'Drums', 'Bass', 'Other'] : ['Vocals', 'Instrumental'];
    await page.getByRole('button', { name: 'Play audio', exact: true }).click();
    await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
    const outputs = [];
    for (const name of names) {
      const event = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download ' + name, exact: true }).click();
      const download = await event, bytes = await readFile(await download.path());
      if (bytes.length !== 58 + samples * 8 || bytes.readUInt16LE(20) !== 3 || bytes.readUInt32LE(46) !== samples) throw new Error('Invalid stem WAV: ' + name);
      let peak = 0; for (let at = 58; at < bytes.length; at += 4) { const sample = bytes.readFloatLE(at); if (!Number.isFinite(sample)) throw new Error('Non-finite stem PCM.'); peak = Math.max(peak, Math.abs(sample)); }
      outputs.push({ name, bytes: bytes.length, peak });
    }
    const event = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download mix', exact: true }).click();
    const mix = await event, bytes = await readFile(await mix.path());
    if (bytes.length !== 58 + samples * 8) throw new Error('Invalid mixed WAV.');
    await mkdir('experiments/results', { recursive: true });
    await page.screenshot({ path: 'experiments/results/studio-' + tool + '-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    if (!await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) throw new Error('Mobile overflow.');
    await page.screenshot({ path: 'experiments/results/studio-' + tool + '-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1080 });
    report.push({ tool, seconds: (Date.now() - started) / 1000, metrics, outputs, playback: 'passed', mixedWav: 'passed' });
    console.log(tool + ' passed');
  }
  if (errors.length || writes.length) throw new Error(JSON.stringify({ errors, writes }));
  await writeFile('experiments/results/studio-smoke.json', JSON.stringify({ report, errors, writes, fixture: 'six seconds of generated diagnostic audio; functional smoke, not a listening-quality evaluation' }, null, 2));
  console.log(JSON.stringify(report.map(({ tool, seconds }) => ({ tool, seconds }))));
} finally { await browser.close(); }
