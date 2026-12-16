import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:5173/#vocals');
  await page.getByLabel('Choose audio file').setInputFiles('experiments/results/fixture-short.wav');
  await page.getByRole('button', { name: 'Remove vocals', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.mixer-card, .notice[role=alert]'), null, { timeout: 180000 });
  if (!await page.locator('.mixer-card').count()) throw new Error(await page.locator('.operation-card').innerText());
  const stems = [];
  for (const name of ['Vocals', 'Instrumental']) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${name}`, exact: true }).click();
    const download = await pending;
    stems.push(await readFile(await download.path()));
  }
  const original = await readFile('experiments/results/fixture-short.wav');
  let offset = 12, originalData;
  while (offset + 8 <= original.length) { const length = original.readUInt32LE(offset + 4); if (original.toString('ascii', offset, offset + 4) === 'data') { originalData = offset + 8; break; } offset += 8 + length + length % 2; }
  if (!originalData) throw new Error('Fixture WAV has no data chunk.');
  const count = stems[0].readUInt32LE(46), rate = stems[0].readUInt32LE(24);
  if (count !== 88200 || stems[1].readUInt32LE(46) !== count || rate !== 44100) throw new Error('Vocal pair sample alignment failed.');
  let maxMixtureError = 0;
  for (let i = 0; i < count * 2; i++) maxMixtureError = Math.max(maxMixtureError, Math.abs(stems[0].readFloatLE(58 + i * 4) + stems[1].readFloatLE(58 + i * 4) - original.readFloatLE(originalData + i * 4)));
  if (maxMixtureError > 1e-6) throw new Error('Vocal residual does not reconstruct the mixture.');
  await page.getByLabel('Choose audio file').setInputFiles('experiments/results/fixture.wav');
  if (await page.getByRole('alertdialog').count()) await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await page.getByRole('button', { name: 'Remove vocals', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
  const started = Date.now();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor({ state: 'hidden' });
  const cancellationMs = Date.now() - started;
  await page.waitForTimeout(1000);
  if (await page.locator('.mixer-card').count() !== 0) throw new Error('Cancelled job completed from a stale worker event.');
  const report = { outputs: ['Vocals', 'Instrumental'], sampleRate: rate, samples: count, maxMixtureError, cancellationMs, stage: 'passed', fixture: 'self-created two-second diagnostic, not a quality score' };
  await writeFile('experiments/results/vocals.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
