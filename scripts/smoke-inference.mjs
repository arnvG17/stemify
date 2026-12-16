// Exercises the actual processing worker without coupling inference to concurrent UI edits.
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const backend = process.argv[2] || 'wasm';
if (!['wasm', 'webgpu'].includes(backend)) throw new Error('Choose wasm or webgpu.');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage(), errors = [], transmissions = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!['GET', 'HEAD'].includes(request.method())) transmissions.push(request.url()); });
  await page.route('**/__inference-check', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Inference check</title>', headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } }));
  await page.route('**/__inference-fixture.wav', route => route.fulfill({ path: 'experiments/results/fixture.wav', contentType: 'audio/wav' }));
  await page.goto(`${process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:5173/'}__inference-check`);
  const started = Date.now();
  const running = page.evaluate(async backend => {
    const path = '/src/core/decode.ts', { decode } = await import(path);
    const blob = await (await fetch('/__inference-fixture.wav')).blob();
    const audio = await decode(new File([blob], 'fixture.wav', { type: 'audio/wav' }), true);
    const worker = new Worker('/src/workers/processing.worker.ts?worker_file&type=module', { type: 'module' });
    return new Promise((resolve, reject) => {
      worker.onerror = event => { worker.terminate(); reject(new Error(event.message)); };
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') { globalThis.inferenceProgress = data.detail; return; }
        worker.terminate();
        if (data.type === 'error') { reject(new Error(data.message)); return; }
        globalThis.inferenceResult = data;
        resolve({ metrics: data.metrics, sampleRate: data.sampleRate, samples: data.tracks[0].channels[0].length });
      };
      worker.postMessage({ type: 'run', id: crypto.randomUUID(), tool: 'stems', channels: audio.channels, sampleRate: audio.sampleRate,
        settings: { sourceBpm: 100, targetBpm: 100, semitones: 0, backend, lowMemory: true, overlap: 0.25 } }, audio.channels.map(channel => channel.buffer));
    });
  }, backend);
  const timer = setInterval(async () => { try { console.log('STATUS:', await page.evaluate(() => globalThis.inferenceProgress)); } catch {} }, 10000);
  let summary;
  try { summary = await running; } finally { clearInterval(timer); }
  const comparisons = [];
  for (let index = 0; index < 4; index++) {
    const downloading = page.waitForEvent('download');
    await page.evaluate(async index => {
      const path = '/src/export/wav.ts', { wavHeader, interleave } = await import(path), track = globalThis.inferenceResult.tracks[index];
      const blob = new Blob([wavHeader(track.channels[0].length, 2, 44100), interleave(track.channels, 0, track.channels[0].length)], { type: 'audio/wav' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${track.name}.wav`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, index);
    const bytes = await readFile(await (await downloading).path()), reference = await readFile(`experiments/results/reference-${index}.f32`);
    if (bytes.readUInt32LE(46) !== summary.samples) throw new Error('Wrong sample count.');
    let energy = 0, error = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < summary.samples; i++) {
      const actual = bytes.readFloatLE(58 + (i * 2 + c) * 4), expected = reference.readFloatLE((c * summary.samples + i) * 4);
      if (!Number.isFinite(actual)) throw new Error('Non-finite output.');
      energy += expected ** 2; error += (actual - expected) ** 2;
    }
    const snrDb = 10 * Math.log10(energy / Math.max(error, 1e-30));
    if (snrDb < 55) throw new Error(`Numerical parity failed for stem ${index}: ${snrDb}`);
    comparisons.push({ index, snrDb });
  }
  const report = { backend, lowMemory: true, ...summary, wallSeconds: (Date.now() - started) / 1000, comparisons, errors, transmissions, physicalPhone: false };
  await writeFile(`experiments/results/inference-low-memory-${backend}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length || transmissions.length) throw new Error('Browser errors or unexpected transmissions.');
} finally { await browser.close(); }
