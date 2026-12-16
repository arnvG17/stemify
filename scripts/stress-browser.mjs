// Repeats the self-created diagnostic fixture; never downloads user audio.
// Run after experiments/native/benchmark.py has generated fixture.wav.
import { chromium } from 'playwright';
import { mkdir, open, readFile, writeFile, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const seconds = Number(process.argv[2] ?? 600), backend = process.argv[3] ?? 'webgpu';
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600 || backend !== 'webgpu') throw new Error('Use an integer duration from 1 to 600 seconds and a valid backend.');
await mkdir('experiments/results', { recursive: true });
const source = await readFile('experiments/results/fixture.wav');
let dataOffset, dataBytes, factOffset;
for (let offset = 12; offset + 8 <= source.length;) {
  const name = source.toString('ascii', offset, offset + 4), size = source.readUInt32LE(offset + 4);
  if (name === 'fact') factOffset = offset + 8;
  if (name === 'data') { dataOffset = offset + 8; dataBytes = size; break; }
  offset += 8 + size + (size % 2);
}
if (!dataOffset || !dataBytes || source.readUInt16LE(20) !== 3 || source.readUInt16LE(22) !== 2 || source.readUInt32LE(24) !== 44100) throw new Error('Expected the native Float32 stereo 44.1 kHz fixture.');
const samples = seconds * 44100, bytes = samples * 8, header = Buffer.from(source.subarray(0, dataOffset));
header.writeUInt32LE(header.length + bytes - 8, 4);
header.writeUInt32LE(bytes, dataOffset - 4);
if (factOffset) header.writeUInt32LE(samples, factOffset);
const fixture = `experiments/results/fixture-${seconds}s.wav`, file = await open(fixture, 'w');
try {
  await file.writeFile(header);
  const data = source.subarray(dataOffset, dataOffset + dataBytes);
  for (let offset = 0; offset < bytes; offset += data.length) await file.writeFile(data.subarray(0, Math.min(data.length, bytes - offset)));
} finally { await file.close(); }

const server = await chromium.launchServer({ channel: 'chrome', headless: true });
const browser = await chromium.connect(server.wsEndpoint());
const memoryPath = resolve(`experiments/results/stress-${seconds}s-memory.json`);
const monitor = spawn(resolve('.venv/Scripts/python.exe'), ['experiments/native/monitor_browser.py', String(server.process().pid), memoryPath], { windowsHide: true, stdio: 'ignore' });
monitor.on('error', error => console.log('MEMORY MONITOR UNAVAILABLE:', error.message));
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  page.setDefaultTimeout(1_800_000);
  const errors = [], transmissions = [], status = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!['GET', 'HEAD'].includes(request.method())) transmissions.push(request.url()); });
  await page.goto(`${process.env.AUDIO_LAB_BASE_URL ?? 'http://127.0.0.1:5173/'}#stems`);
  await page.getByLabel('Choose audio file').setInputFiles(fixture);
  const started = Date.now();
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  while (!await page.locator('.mixer-card, .notice[role=alert]').count()) {
    if (Date.now() - started > 1_800_000) throw new Error('Stress run exceeded 30 minutes.');
    const before = Date.now();
    const detail = await page.locator('.operation-card').innerText({ timeout: 5000 });
    status.push({ seconds: (Date.now() - started) / 1000, queryMs: Date.now() - before, detail });
    console.log('STATUS:', status.at(-1));
    // Exercise an actual UI dialog while work is running.
    if (status.length === 3) {
      await page.getByRole('button', { name: 'How it works', exact: true }).first().click({ timeout: 5000 });
      await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 5000 });
      await page.getByRole('button', { name: 'Close dialog' }).click({ timeout: 5000 });
    }
    await page.waitForTimeout(15_000);
  }
  if (await page.locator('.notice[role=alert]').count()) throw new Error(await page.locator('.notice[role=alert]').innerText());
  const actions = page.locator('.mixer-card');
  const metrics = JSON.parse(await actions.getAttribute('data-metrics'));
  const actualSamples = Number(await actions.getAttribute('data-sample-count'));
  const sampleRate = Number(await actions.getAttribute('data-sample-rate'));
  if (actualSamples !== samples || sampleRate !== 44100) throw new Error('Duration or sample rate changed.');
  await writeFile(`experiments/results/stress-${seconds}s-completed.json`, JSON.stringify({ seconds, backend, metrics, samples: actualSamples, sampleRate, pageErrors: errors, note: 'Inference completed; playback and exports are checked separately.' }, null, 2));
  await page.getByRole('button', { name: 'Play audio', exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
  const outputs = [];
  for (const stem of await page.locator('.stem-title strong').allTextContents()) {
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${stem}`, exact: true }).click();
    const download = await event, outputPath = resolve(`experiments/results/stress-${seconds}s-${stem}.wav`);
    await download.saveAs(outputPath);
    const output = await readFile(outputPath);
    if (output.length !== 58 + bytes || output.readUInt32LE(46) !== samples) throw new Error('Invalid exported WAV length.');
    let maxAbs = 0;
    for (let i = 58; i < output.length; i += 4) {
      const value = output.readFloatLE(i);
      if (!Number.isFinite(value)) throw new Error('Non-finite exported sample.');
      maxAbs = Math.max(maxAbs, Math.abs(value));
    }
    outputs.push({ stem, bytes: output.length, maxAbs });
    await download.delete(); await unlink(outputPath);
  }
  await page.screenshot({ path: `experiments/results/stress-${seconds}s.png`, fullPage: true });
  await page.getByRole('button', { name: 'Clear audio' }).click();
  if (await page.getByRole('alertdialog').count()) await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  if (await page.locator('.bottom-player').count()) throw new Error('The cleared player still holds visible audio.');
  const report = { seconds, backend, metrics, samples: actualSamples, sampleRate, wallSeconds: (Date.now() - started) / 1000, outputs, pageErrors: errors, nonGetRequests: transmissions, maxStatusQueryMs: Math.max(...status.map(item => item.queryMs)), note: 'Single synthetic repeated fixture; completion/memory stress, not musical quality.' };
  await writeFile(`experiments/results/stress-${seconds}s.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length || transmissions.length) throw new Error('Unexpected page errors or network writes.');
} finally {
  await browser.close(); await server.close();
  // The monitor exits when this Chrome process ends and writes its final peak.
}
