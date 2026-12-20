// Real inference in desktop Chrome with phone policy signals; not physical-phone qualification.
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const backend = process.argv[2] || 'wasm';
const baseUrl = process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:5173/';
if (!['wasm', 'webgpu'].includes(backend)) throw new Error('Choose wasm or webgpu.');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Diagnostic) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' });
  await context.addInitScript(backend => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 4 });
    if (backend === 'wasm') Object.defineProperty(navigator, 'gpu', { value: undefined });
  }, backend);
  const page = await context.newPage(), errors = [], transmissions = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!['GET', 'HEAD'].includes(request.method())) transmissions.push(request.url()); });
  page.on('console', message => { if (message.type() === 'error') console.log('CONSOLE:', message.text().slice(0, 200)); });
  await page.goto(`${baseUrl}#stems`);
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles('experiments/results/fixture.wav');
  const started = Date.now();
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  const timer = setInterval(async () => { try { console.log('STATUS:', await page.getByRole('status', { name: 'Processing status' }).innerText({ timeout: 1000 })); } catch {} }, 10000);
  try { await page.waitForFunction(() => document.querySelector('.mixer-card, .notice[role=alert]'), null, { timeout: 600000 }); }
  finally { clearInterval(timer); }
  if (await page.locator('.notice[role=alert]').count()) throw new Error(await page.locator('.notice[role=alert]').innerText());
  const mixer = page.locator('.mixer-card'), metrics = JSON.parse(await mixer.getAttribute('data-metrics'));
  const samples = Number(await mixer.getAttribute('data-sample-count'));
  if (metrics.engine !== (backend === 'wasm' ? 'CPU · WASM (1 thread)' : 'WebGPU')) throw new Error(`Unexpected engine ${metrics.engine}`);
  const comparisons = [];
  for (const [name, index] of [['Drums', 0], ['Bass', 1], ['Other', 2], ['Vocals', 3]]) {
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${name}`, exact: true }).click();
    const bytes = await readFile(await (await downloading).path()), reference = await readFile(`experiments/results/reference-${index}.f32`);
    if (bytes.readUInt32LE(46) !== samples) throw new Error('Wrong output length.');
    let signal = 0, residual = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < samples; i++) {
      const actual = bytes.readFloatLE(58 + (i * 2 + c) * 4), expected = reference.readFloatLE((c * samples + i) * 4);
      if (!Number.isFinite(actual)) throw new Error('Non-finite output.');
      signal += expected * expected; residual += (actual - expected) ** 2;
    }
    const snrDb = 10 * Math.log10(signal / Math.max(residual, 1e-30));
    if (snrDb < 55) throw new Error(`Numerical parity failed for ${name}: ${snrDb}`);
    comparisons.push({ name, snrDb });
  }
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await page.getByRole('button', { name: 'Pause audio', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
  if (!await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) throw new Error('Mobile layout overflows.');
  await page.screenshot({ path: `experiments/results/device-${backend}.png`, fullPage: true });
  const report = { policy: 'Phone signals emulated in desktop Chrome; not a physical phone', baseUrl, backend, wallSeconds: (Date.now() - started) / 1000, samples, metrics, comparisons, errors, transmissions };
  await writeFile(`experiments/results/device-${backend}${baseUrl.startsWith('https://') ? '-live' : ''}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length || transmissions.length) throw new Error('Unexpected browser errors or audio network requests.');
} finally { await browser.close(); }
