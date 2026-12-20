// Reproducible, local-only real-recording separation comparison.
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile, appendFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { wavHeader } from '../src/export/wav.ts';
import { MODELS } from '../src/models/registry.ts';

const root = resolve(import.meta.dirname, '..');
const destination = join(root, 'experiments/results/dermot-quality');
const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const baseUrl = process.env.AUDIO_LAB_BASE_URL ?? 'http://127.0.0.1:5173/';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(destination, { recursive: true });

function wavInfo(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Expected RIFF WAV.');
  let format, channels, sampleRate, bits, offset, size;
  for (let at = 12; at + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', at, at + 4), length = bytes.readUInt32LE(at + 4);
    if (name === 'fmt ') {
      format = bytes.readUInt16LE(at + 8); channels = bytes.readUInt16LE(at + 10);
      sampleRate = bytes.readUInt32LE(at + 12); bits = bytes.readUInt16LE(at + 22);
    }
    if (name === 'data') { offset = at + 8; size = length; break; }
    at += 8 + length + length % 2;
  }
  if (format !== 3 || channels !== 2 || sampleRate !== 44100 || bits !== 32 || !offset || offset + size !== bytes.length) throw new Error('Expected a complete stereo Float32 44.1 kHz WAV.');
  return { offset, size, samples: size / 8, sampleRate, channels, format, bits };
}
async function validateWav(path, samples) {
  const bytes = await readFile(path), info = wavInfo(bytes);
  if (info.samples !== samples) throw new Error('Sample-count mismatch: ' + path);
  let peak = 0, energy = 0;
  for (let at = info.offset; at < bytes.length; at += 4) {
    const sample = bytes.readFloatLE(at);
    if (!Number.isFinite(sample)) throw new Error('Invalid sample: ' + path);
    peak = Math.max(peak, Math.abs(sample)); energy += sample * sample;
  }
  return { file: path, ...info, peak, rms: Math.sqrt(energy / (samples * 2)), sha256: sha256(bytes) };
}

const server = await chromium.launchServer({ channel: 'chrome', headless: true });
const browser = await chromium.connect(server.wsEndpoint());
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
page.setDefaultTimeout(60_000);
const pageErrors = [], transmissions = [];
page.on('pageerror', error => pageErrors.push(error.message));
page.on('request', request => {
  if (!['GET', 'HEAD'].includes(request.method())) transmissions.push({ method: request.method(), url: request.url() });
});
try {
  if (args.includes('--prepare')) {
    const source = resolve(option('--prepare'));
    await page.goto(baseUrl + '#stems');
    await page.evaluate(() => {
      const input = document.createElement('input'); input.type = 'file'; input.id = 'quality-source';
      document.body.append(input);
    });
    await page.locator('#quality-source').setInputFiles(source);
    const pendingDownload = page.waitForEvent('download');
    const decoded = await page.evaluate(async () => {
      const decodePath = '/src/core/decode.ts', wavPath = '/src/export/wav.ts';
      const { decode } = await import(decodePath), { wavStream } = await import(wavPath);
      const file = document.querySelector('#quality-source').files[0];
      const audio = await decode(file, true);
      const blob = await new Response(wavStream(audio.channels, audio.sampleRate)).blob();
      const url = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'source.wav'; document.body.append(anchor); anchor.click();
      return { samples: audio.channels[0].length, sampleRate: audio.sampleRate, sourceRate: audio.sourceRate, duration: audio.duration };
    });
    const download = await pendingDownload;
    const canonical = join(destination, 'source.wav');
    await download.saveAs(canonical);
    const bytes = await readFile(canonical), info = wavInfo(bytes);
    const excerpts = [];
    for (const [start, end] of [[20, 50], [80, 110], [150, 180]]) {
      const label = 'excerpt-' + String(start).padStart(3, '0') + '-' + String(end).padStart(3, '0');
      const samples = (end - start) * info.sampleRate, path = join(destination, label + '.wav');
      await writeFile(path, Buffer.concat([wavHeader(samples, 2, info.sampleRate), bytes.subarray(info.offset + start * info.sampleRate * 8, info.offset + end * info.sampleRate * 8)]));
      excerpts.push({ label, start, end, path, samples, sha256: sha256(await readFile(path)) });
    }
    const manifest = {
      source, sourceBytes: (await stat(source)).size, sourceSha256: sha256(await readFile(source)),
      canonical, canonicalSha256: sha256(bytes), ...decoded, excerpts,
      host: { cpu: os.cpus()[0]?.model, logicalProcessors: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30 },
      note: 'Shared PCM decoded once by the application; no audio uploads. MP3 metadata duration is not used as the decoded sample count.',
    };
    await writeFile(join(destination, 'input.json'), JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify(manifest, null, 2));
  } else {
    const backend = option('--backend', 'webgpu'), tool = option('--tool', 'stems'), scope = option('--scope', 'excerpts');
    if (backend !== 'webgpu') throw new Error('The selected website recipe uses WebGPU only. Historical CPU comparison outputs are retained separately.');
    if (!['stems', 'vocals'].includes(tool) || !['full', 'excerpts'].includes(scope)) throw new Error('Invalid comparison options.');
    const prefix = option('--prefix', 'browser');
    if (!/^[a-z][a-z0-9-]*$/.test(prefix)) throw new Error('Invalid output prefix.');
    if (args.includes('--input') && scope !== 'full') throw new Error('Use --input only with a full-song comparison.');
    const input = JSON.parse(await readFile(join(destination, 'input.json'), 'utf8'));
    const cases = scope === 'full' ? [{ label: 'full', path: input.canonical, samples: input.samples }] : input.excerpts;
    const method = prefix + '-' + tool + '-' + backend;
    const methodDirectory = join(destination, method);
    await mkdir(methodDirectory, { recursive: true });
    const monitor = spawn(join(root, '.venv/Scripts/python.exe'), [
      'experiments/native/monitor_browser.py', String(server.process().pid), join(methodDirectory, 'memory-' + scope + '.json'),
    ], { cwd: root, windowsHide: true, stdio: 'ignore' });
    monitor.on('error', error => console.log('Memory monitor unavailable: ' + error.message));
    const reports = [];
    for (const testCase of cases) {
      const output = join(methodDirectory, testCase.label), reportPath = join(output, 'run.json');
      await mkdir(output, { recursive: true });
      try {
        if (prefix === 'website' && !args.includes('--resume')) throw new Error('Website verification renders fresh outputs by default.');
        const previous = JSON.parse(await readFile(reportPath, 'utf8'));
        if (previous.sourceSha256 !== input.canonicalSha256 || previous.stage !== 'passed') throw new Error('Stale run.');
        for (const track of previous.tracks) {
          if ((await validateWav(track.file, testCase.samples)).sha256 !== track.sha256) throw new Error('Changed output file.');
        }
        console.log('REUSED: ' + method + '/' + testCase.label);
        reports.push(previous); continue;
      } catch { /* Incomplete cases are rerun; completed audio is never treated as passed without validation. */ }
      await page.goto(baseUrl + '#' + tool);
      const capabilities = await page.evaluate(async () => {
        const adapter = await navigator.gpu?.requestAdapter();
        return { isolated: crossOriginIsolated, webgpu: !!adapter, adapter: adapter?.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, device: adapter.info.device, description: adapter.info.description } : null };
      });
          const inputPath = args.includes('--input') ? resolve(option('--input')) : testCase.path;
      if (args.includes('--input') && sha256(await readFile(inputPath)) !== input.sourceSha256) throw new Error('The supplied MP3 differs from the approved recording.');
      await page.getByLabel('Choose audio file').setInputFiles(inputPath);
      if (await page.getByRole('alertdialog').count()) await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
      const started = Date.now(), statuses = [];
      await page.getByRole('button', { name: tool === 'stems' ? 'Create stems' : 'Remove vocals', exact: true }).click();
      for (;;) {
        if (await page.locator('.mixer-card').count()) break;
        if (await page.locator('.notice[role=alert]').count()) throw new Error(await page.locator('.notice[role=alert]').innerText());
        if (Date.now() - started > 3_600_000) throw new Error('Browser case exceeded one hour.');
        const status = { seconds: (Date.now() - started) / 1000, detail: await page.locator('.operation-card').innerText() };
        statuses.push(status);
        await appendFile(join(output, 'status.jsonl'), JSON.stringify(status) + '\n');
        console.log(method + '/' + testCase.label + ': ' + status.detail.replaceAll('\n', ' | '));
        await page.waitForTimeout(10_000);
      }
      const actions = page.locator('.mixer-card');
      const metrics = JSON.parse(await actions.getAttribute('data-metrics'));
      if (metrics.engine !== 'WebGPU' || metrics.profile !== (tool === 'vocals' ? MODELS.vocals.id : 'htdemucs-webgpu-25-v1') || metrics.modelSha256 !== MODELS[tool].sha256 || metrics.overlap !== .25) throw new Error('The actual inference configuration differs from the approved recipe.');
      if (Number(await actions.getAttribute('data-sample-count')) !== testCase.samples || Number(await actions.getAttribute('data-sample-rate')) !== 44100) throw new Error('Result alignment failed.');
      await page.waitForFunction(() => {
        const play = document.querySelector('button[aria-label="Play audio"]');
        return play && !play.disabled && document.querySelector('button[aria-label="Solo Vocals"]')?.getAttribute('aria-pressed') === 'false';
      });
      const otherStem = tool === 'stems' ? 'Drums' : 'Instrumental';
      await page.getByRole('button', { name: 'Solo ' + otherStem, exact: true }).click();
      await page.waitForFunction(other => document.querySelector('button[aria-label="Solo Vocals"]')?.getAttribute('aria-pressed') === 'false' && document.querySelector('button[aria-label="Solo ' + other + '"]')?.getAttribute('aria-pressed') === 'true', otherStem);
      await page.getByRole('button', { name: 'Solo Vocals', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('button[aria-label="Solo Vocals"]')?.getAttribute('aria-pressed') === 'true');
      await page.getByRole('button', { name: 'Play audio', exact: true }).click();
      await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
      const tracks = [];
      for (const name of await page.locator('.stem-title strong').allTextContents()) {
        const pending = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Download ' + name, exact: true }).click();
        const download = await pending, path = join(output, name.toLowerCase() + '.wav');
        await download.saveAs(path);
        tracks.push({ name, ...await validateWav(path, testCase.samples) });
      }
      if (pageErrors.length || transmissions.length) throw new Error('Browser errors or unexpected outgoing request: ' + JSON.stringify({ pageErrors, transmissions }));
      let approvedReference;
      if (args.includes('--reference')) {
        const referenceMethod = option('--reference');
        if (!/^[a-z][a-z0-9-]*$/.test(referenceMethod)) throw new Error('Invalid reference method.');
        const reference = JSON.parse(await readFile(join(destination, referenceMethod, testCase.label, 'run.json'), 'utf8'));
        if (reference.sourceSha256 !== input.canonicalSha256) throw new Error('Reference uses another recording.');
        const matches = tracks.map(track => ({ name: track.name, identical: reference.tracks.find(row => row.name === track.name)?.sha256 === track.sha256 }));
        if (matches.some(match => !match.identical)) throw new Error('Website WAV samples differ from the approved reference: ' + JSON.stringify(matches));
        approvedReference = { method: referenceMethod, matches, stage: 'sample-identical' };
      }
      const report = { stage: 'passed', method, label: testCase.label, baseUrl, modelDelivery: 'application model loader', sourceSha256: input.canonicalSha256, input: inputPath, sampleRate: 44100, samples: testCase.samples, overlap: 0.25, shifts: 0, metrics, wallSeconds: (Date.now() - started) / 1000, capabilities, tracks, statuses, pageErrors, transmissions, approvedReference, preview: { initialSolo: null, initialMix: tool === 'vocals' ? 'Instrumental' : 'Full mix', exclusiveSolo: true, playback: 'passed' } };
      if (prefix === 'website') {
        await page.screenshot({ path: join(output, 'website.png'), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        if (!await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) throw new Error('The populated mobile player overflows the viewport.');
        await page.screenshot({ path: join(output, 'website-mobile.png'), fullPage: true });
      }
      await writeFile(reportPath, JSON.stringify(report, null, 2));
      reports.push(report);
      console.log('PASSED: ' + method + '/' + testCase.label + ' in ' + report.wallSeconds.toFixed(1) + ' s');
      await page.getByRole('button', { name: 'Clear queue', exact: true }).click();
    }
    await writeFile(join(methodDirectory, scope + '.json'), JSON.stringify(reports, null, 2));
  }
} finally {
  await browser.close();
  await server.close();
}
