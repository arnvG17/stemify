import { chromium } from 'playwright';
import { writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const backend = process.argv[2] ?? 'webgpu';
if (backend !== 'webgpu') throw new Error('Website separation uses the selected WebGPU recipe only.');
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  page.setDefaultTimeout(300_000);
  const errors = [], requests = [];
  page.on('pageerror', error => { errors.push(error.message); console.log('PAGE ERROR:', error.message); });
  page.on('console', message => { if (message.type() === 'error') console.log('CONSOLE:', message.text().slice(0, 300)); });
  page.on('request', request => { if (!['GET', 'HEAD'].includes(request.method())) requests.push({ method: request.method(), url: request.url() }); });
  await page.goto(`${process.env.AUDIO_LAB_BASE_URL ?? 'http://127.0.0.1:5173/'}#stems`);
  const capabilities = await page.evaluate(async () => ({ isolated: crossOriginIsolated, cores: navigator.hardwareConcurrency, webgpu: !!(await navigator.gpu?.requestAdapter()) }));
  console.log('CAPABILITIES:', JSON.stringify(capabilities));
  await page.getByLabel('Choose audio file').setInputFiles('experiments/results/fixture.wav');
  const started = Date.now();
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  const timer = setInterval(async () => { try { console.log('STATUS:', await page.locator('.operation-card').innerText({ timeout: 1000 })); } catch { } }, 10000);
  await page.waitForFunction(() => document.querySelector('.mixer-card, .notice[role=alert]'), null, { timeout: 300000 });
  clearInterval(timer);
  const wallSeconds = (Date.now() - started) / 1000;
  const summary = page.locator('.mixer-card');
  const successful = await page.locator('.mixer-card').count() > 0;
  const state = successful ? { stage: 'completed', metrics: JSON.parse(await summary.getAttribute('data-metrics')), samples: Number(await summary.getAttribute('data-sample-count')), tracks: await page.locator('.stem-title strong').allTextContents() }
    : { stage: 'failed', error: await page.locator('.notice[role=alert]').innerText() };
  await page.screenshot({ path: `experiments/results/separation-${backend}.png`, fullPage: true });
  const comparison = [];
  if (state.stage === 'completed') {
    for (let index = 0; index < 4; index++) {
      const reference = await readFile(`experiments/results/reference-${['Drums', 'Bass', 'Other', 'Vocals'].indexOf(state.tracks[index])}.f32`);
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: `Download ${state.tracks[index]}`, exact: true }).click();
      const download = await pending, bytes = await readFile(await download.path());
      const length = state.samples;
      if (bytes.readUInt32LE(46) !== length) throw new Error('WAV sample count mismatch.');
      let energy = 0, error = 0, maxAbs = 0;
      for (let c = 0; c < 2; c++) for (let i = 0; i < length; i++) {
        const ref = reference.readFloatLE((c * length + i) * 4), actual = bytes.readFloatLE(58 + (i * 2 + c) * 4), diff = ref - actual;
        energy += ref * ref; error += diff * diff; maxAbs = Math.max(maxAbs, Math.abs(diff));
      }
      comparison.push({ stem: state.tracks[index], snrDb: 10 * Math.log10(energy / Math.max(1e-30, error)), maxAbs });
    }
  }
  const report = { backend, capabilities, host: { cpu: os.cpus()[0]?.model, memoryGiB: os.totalmem() / 2 ** 30 }, wallSeconds, ...state, comparison, pageErrors: errors, nonGetRequests: requests, fixture: 'self-created synthetic diagnostic; not a listening evaluation' };
  await writeFile(`experiments/results/browser-${backend}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (state.stage !== 'completed') process.exitCode = 1;
} finally { await browser.close(); }
