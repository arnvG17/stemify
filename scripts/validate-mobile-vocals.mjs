// Real inference in desktop Chrome with Android browser signals.
// Usage: node scripts/validate-mobile-vocals.mjs path/to/song.mp3 [YouTube URL]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseFile } from 'music-metadata';
import { chromium, devices } from 'playwright';

const [song, youtube] = process.argv.slice(2);
if (!song) throw new Error('Supply a local MP3 containing vocals and music.');
const base = process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:5173/';
const selected = process.env.STEMIFY_VOCAL_TEST_MODEL || 'auto';
const profile = { blend: 'blend-mobile-v1', auto: 'umxhq-mobile-vocals-clean-v1', 'open-unmix-clean': 'umxhq-mobile-vocals-clean-v1', 'open-unmix-strong': 'umxhq-mobile-vocals-strong-v1', mdx23c: 'mdx23c-vocals-v1' }[selected];
if (!profile) throw new Error('Unknown compact model selection.');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const { defaultBrowserType: _browserType, ...device } = devices['Pixel 7'];
  const context = await browser.newContext({ ...device, acceptDownloads: true });
  await context.addInitScript(({ memory, silent }) => {
    Object.defineProperty(navigator, 'deviceMemory', { value: memory });
    let gpuProbes = 0;
    Object.defineProperty(navigator, 'gpu', { get: () => { gpuProbes++; return undefined; } });
    const Context = window.AudioContext;
    window.AudioContext = class extends Context {
      constructor(options) { super(silent ? { ...options, sinkId: { type: 'none' } } : options); window.playContext = this; }
    };
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    let decoded;
    OfflineAudioContext.prototype.decodeAudioData = async function (buffer) {
      const audio = await decode.call(this, buffer);
      const samples = Array.from({ length: audio.numberOfChannels }, (_, channel) => {
        const pcm = audio.getChannelData(channel);
        return Array.from({ length: 96 }, (_, i) => pcm[Math.floor(i * (pcm.length - 1) / 95)]);
      });
      decoded = { frames: audio.length, rate: audio.sampleRate, samples };
      return audio;
    };
    window.vocalDiagnostics = () => ({ decoded, gpuProbes });
  }, { memory: selected === 'blend' ? 8 : 2, silent: process.env.STEMIFY_SILENT_OUTPUT === '1' });

  const page = await context.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('crash', () => errors.push('Chrome renderer crashed.'));
  context.on('request', request => requests.push({ url: new URL(request.url()).pathname, method: request.method() }));
  const download = async name => {
    try {
      const [event] = await Promise.all([
        page.waitForEvent('download', { timeout: 45_000 }),
        page.getByRole('button', { name, exact: true }).click({ timeout: 8_000 }),
      ]);
      return event.path();
    } catch (error) {
      const notice = await page.locator('.notice[role=alert]').allTextContents();
      throw new Error(`${name} failed. ${notice.join(' ')}`, { cause: error });
    }
  };
  async function separate(label) {
    console.log(`${label}: starting separation`);
    await page.getByLabel('Vocal model', { exact: true }).selectOption(selected);
    const extra = process.env.STEMIFY_NATURAL !== '1';
    await page.getByLabel('Extra isolation').setChecked(extra);
    await page.getByRole('button', { name: 'Remove vocals', exact: true }).click();
    const timer = setInterval(async () => {
      try { console.log(await page.getByRole('status', { name: 'Processing status' }).innerText({ timeout: 1000 })); } catch { /* The result may have arrived. */ }
    }, 15_000);
    try { await page.locator('.mixer-card, .notice[role=alert]').first().waitFor({ timeout: 600_000 }); }
    finally { clearInterval(timer); }
    const error = page.locator('.notice[role=alert]');
    if (await error.count()) throw new Error(await error.innerText());
    const { decoded, gpuProbes } = await page.evaluate(() => window.vocalDiagnostics());
    const metrics = JSON.parse(await page.locator('.mixer-card').getAttribute('data-metrics'));
    assert.equal(metrics.profile, profile);
    if (process.env.STEMIFY_RELOAD_TEST && label === 'Local MP3') assert(metrics.restoredSegments > 0, 'No sections were restored.');
    assert.equal(gpuProbes, 0);
    assert.equal(decoded.rate, 22050);
    assert.equal(Number(await page.locator('.mixer-card').getAttribute('data-sample-count')), decoded.frames);
    await page.getByRole('button', { name: 'Play audio', exact: true }).click({ timeout: 15_000 });
    await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Playback position"]').value) > 0.05, null, { timeout: 12000 }).catch(async error => {
      console.log(await page.evaluate(() => ({ visibility: document.visibilityState, audio: window.playContext?.state,
        time: window.playContext?.currentTime, error: document.querySelector('.notice')?.textContent, label: document.querySelector('.round-play')?.getAttribute('aria-label') })));
      throw error;
    });
    await page.getByRole('button', { name: 'Pause audio', exact: true }).click();

    const names = ['Download Vocals', 'Download Instrumental'];
    const wavs = [];
    for (const name of names) wavs.push(await readFile(await download(name)));
    for (const wav of wavs) {
      assert.equal(wav.readUInt32LE(24), decoded.rate);
      assert.equal(wav.readUInt32LE(46), decoded.frames);
      assert.equal(wav.readUInt16LE(22), decoded.samples.length);
    }
    let maxError = 0, peakVocal = 0, peakBacking = 0;
    for (const [channel, pcm] of decoded.samples.entries()) for (const [i, sample] of pcm.entries()) {
      const offset = 58 + 4 * (Math.floor(i * (decoded.frames - 1) / 95) * decoded.samples.length + channel);
      const [vocal, backing] = wavs.map(wav => wav.readFloatLE(offset));
      maxError = Math.max(maxError, Math.abs(vocal + backing - sample));
      peakVocal = Math.max(peakVocal, Math.abs(vocal)); peakBacking = Math.max(peakBacking, Math.abs(backing));
    }
    assert.equal(metrics.extraIsolation, extra);
    if (!extra) assert(maxError < 1e-6);
    else assert(Number.isFinite(maxError) && maxError > 0 && maxError < 1);
    assert(peakVocal > 0.001 && peakBacking > 0.001, 'Expected audible vocal and instrumental outputs.');
    await page.getByLabel('Export format').selectOption('mp3');
    for (const name of names) {
      const { format } = await parseFile(await download(name));
      assert(Math.abs(format.duration - decoded.frames / decoded.rate) < 0.15, 'Unexpected MP3 duration.');
    }
    await page.getByLabel('Export format').selectOption('wav');
    console.log(JSON.stringify({ label, duration: decoded.frames / decoded.rate, maxError, peakVocal, peakBacking, metrics }));
  }

  await page.goto(new URL('#vocals', base).href);
  await page.getByLabel('Vocal model').waitFor();
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song);
  if (process.env.STEMIFY_RELOAD_TEST) {
    await page.getByRole('button', { name: 'Remove vocals' }).click();
    await page.waitForFunction(() => {
      const progress = document.querySelector('.separation-status progress');
      return progress?.value > .2 && document.querySelector('.separation-status-heading')?.innerText.includes('Separating');
    }, null, { timeout: 90000 });
    await page.reload();
    await page.getByText(/previous run stopped early/).waitFor();
    await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song);
  }
  await separate('Local MP3');
  const modelDownloads = () => requests.filter(({ method, url }) => method === 'GET' && /\.onnx$|\/__models\//.test(url)).length;
  const firstDownloads = modelDownloads();
  assert(firstDownloads > 0);
  await page.reload();
  if (youtube) {
    await page.getByRole('button', { name: 'YouTube link' }).click();
    await page.getByLabel('YouTube video link').fill(youtube);
    await page.getByRole('button', { name: 'Import audio', exact: true }).click();
    await page.locator('.uploaded-audio, .youtube-error').first().waitFor({ timeout: 90_000 });
    if (await page.locator('.youtube-error').count()) throw new Error(await page.locator('.youtube-error').innerText());
    await separate('YouTube-imported MP3');
  } else {
    await page.getByLabel('Choose audio file', { exact: true }).setInputFiles(song);
    await separate('Cached local MP3');
  }
  assert.equal(modelDownloads(), firstDownloads, 'Expected the second run to reuse the verified cached model.');
  assert.equal(requests.some(({ url }) => /htdemucs|Kim_Vocal_2|e5e425c|asyncify/i.test(url)), false);
  assert.deepEqual(requests.filter(({ method, url }) => !['GET', 'HEAD'].includes(method) && url !== '/api/youtube/import'), []);
  assert.deepEqual(errors, []);
  console.log('Verified cold and cached mobile vocal runs. Physical phone: false.');
} finally { await browser.close(); }
