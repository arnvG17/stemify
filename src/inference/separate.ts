import * as ort from 'onnxruntime-web/webgpu';
import { separateStudioVocals } from './studio-vocals';
import { MODELS, type ModelDescriptor } from '../models/registry';
import { loadModel } from '../models/cache';
import { makePeaks, segmentStarts, transitionWindow } from './segments';
import type { Metrics, Progress, Settings, Track } from '../core/types';
import { prepareModelInput, standaloneMask, standaloneIspec } from '../vendor/demucs-web/spectrogram.js';
import { normalization } from './normalization';
import { SEPARATION_PROFILE } from '../core/settings';
import { loadRuntimeBinary } from './runtime';
import { GpuInferenceError } from './errors';
import { withDeadline } from '../core/deadline';
let loaded: { key: string; session: ort.InferenceSession; engine: string } | undefined;
let configured = false;
function configure() {
  if (configured) return;
  configured = true;
  ort.env.wasm.wasmPaths = {
    mjs: `${globalThis.location.origin}/runtime/ort-wasm-simd-threaded.asyncify.mjs`,
  };
  ort.env.wasm.initTimeout = 90_000;
  // Start with the bounded single-thread worker path. Threaded WASM is a later
  // qualification: nested thread pools materially change peak model memory.
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
}
async function getSession(model: ModelDescriptor, settings: Settings, progress: (p: Progress) => void, mobile: boolean) {
  configure();
  let backend = settings.backend;
  if (backend !== 'wasm') {
    let available = false;
    try {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<NonNullable<typeof ort.env.webgpu.adapter> | null> } }).gpu;
      if (mobile) progress({ stage: 'loading', progress: 0, detail: 'Checking GPU access…' });
      const request = gpu?.requestAdapter();
      const adapter = request && await (mobile ? withDeadline(request, 5_000, 'The GPU did not respond.') : request);
      available = !!adapter;
      // ONNX Runtime can use the adapter we already opened in this worker.
      if (mobile && adapter) ort.env.webgpu.adapter = adapter;
    }
    catch { /* An unavailable adapter is recoverable through the CPU backend. */ }
    if (!available && backend === 'webgpu') throw new GpuInferenceError('WebGPU is unavailable in this browser. GPU separation needs a WebGPU-capable browser and device.');
    backend = available ? 'webgpu' : 'wasm';
  }
  const key = `${model.sha256}:${backend}:${!!settings.lowMemory}`;
  if (loaded?.key === key) return loaded;
  await releaseSession();
  const bytes = await loadModel(model, progress, mobile);
  progress({ stage: 'loading', progress: 0, detail: `Preparing ${backend === 'wasm' ? 'CPU' : 'WebGPU'} inference…`, engine: backend === 'wasm' ? 'CPU · WASM' : 'WebGPU' });
  ort.env.wasm.wasmBinary = await loadRuntimeBinary();
  if (mobile) progress({ stage: 'initializing', progress: 0, detail: `Starting ${backend === 'wasm' ? 'CPU' : 'GPU'} separation…` });
  let session: ort.InferenceSession;
  try {
    session = await ort.InferenceSession.create(bytes, { executionProviders: [backend], graphOptimizationLevel: 'basic',
      ...(settings.lowMemory ? { enableCpuMemArena: false, enableMemPattern: false } : {}) });
  } catch (error) {
    if (backend === 'webgpu') throw new GpuInferenceError(error instanceof Error ? error.message : 'GPU initialization failed.');
    throw error;
  }
  if ((model.graph === 'waveform' && (session.inputNames.length !== 1 || session.inputNames[0] !== 'mix' || !session.outputNames.includes('stems'))) || (model.graph === 'spectrogram' && session.inputNames.length !== 2)) {
    await session.release(); throw new Error('The model tensor contract does not match this version of Stemify.');
  }
  loaded = { key, session, engine: backend === 'wasm' ? `CPU · WASM (${ort.env.wasm.numThreads} thread${ort.env.wasm.numThreads === 1 ? '' : 's'})` : 'WebGPU' };
  return loaded;
}
export async function releaseSession() { if (loaded) { const current = loaded; loaded = undefined; await current.session.release(); } }
export async function separate(channels: Float32Array[], settings: Settings, vocalOnly: boolean, progress: (p: Progress) => void, mobile = false): Promise<{ tracks: Track[]; metrics: Metrics }> {
  if (vocalOnly) return separateStudioVocals(channels, settings, progress, mobile, ort);
  const started = performance.now(), model = vocalOnly ? MODELS.vocals : MODELS.stems;
  const { mean, std } = normalization(channels);
  const { session, engine } = await getSession(model, settings, progress, mobile);
  const loadMs = performance.now() - started;
  const length = channels[0].length, size = model.samples;
  const starts = segmentStarts(length, size, settings.overlap), window = transitionWindow(size, settings.overlap);
  const selected = vocalOnly ? [3] : [0, 1, 2, 3];
  const output = selected.map(() => [new Float32Array(length), new Float32Array(length)]);
  const weights = new Float32Array(length), input = new Float32Array(2 * size);
  // Match Demucs CLI's reversible global normalization. Do not peak-normalize
  // each stem: that destroys the musical level relationship between outputs.
  let inferenceMs = 0;
  if (mobile) progress({ stage: 'processing', progress: 0, detail: `Separating segment 1 of ${starts.length} on ${engine}`, engine });
  for (let index = 0; index < starts.length; index++) {
    const start = starts[index], count = Math.min(size, length - start);
    input.fill(0);
    for (let c = 0; c < 2; c++) for (let s = 0; s < count; s++) input[c * size + s] = (channels[c][start + s] - mean) / std;
    const before = performance.now();
    const tensors: ort.Tensor[] = [];
    const feeds: Record<string, ort.Tensor> = {};
    if (model.graph === 'spectrogram') {
      const prepared = prepareModelInput(input.subarray(0, size), input.subarray(size));
      tensors.push(new ort.Tensor('float32', prepared.waveform, [1, 2, size]), new ort.Tensor('float32', prepared.magSpec, [1, 4, 2048, 336]));
      feeds[session.inputNames[0]] = tensors[0]; feeds[session.inputNames[1]] = tensors[1];
    } else { tensors.push(new ort.Tensor('float32', input, [1, 2, size])); feeds.mix = tensors[0]; }
    let result: Record<string, ort.Tensor>;
    try { result = await session.run(feeds); }
    catch (error) {
      tensors.forEach(t => t.dispose());
      if (engine === 'WebGPU') throw new GpuInferenceError(error instanceof Error ? error.message : 'GPU processing failed.');
      throw error;
    }
    try {
      let values: Float32Array;
      if (model.graph === 'spectrogram') {
        const time = Object.values(result).find(t => t.dims.join(',') === `1,4,2,${size}`);
        const frequency = Object.values(result).find(t => t.dims.join(',') === '1,4,4,2048,336');
        if (!time || !frequency) throw new Error('Unexpected spectrogram model output shapes.');
        values = new Float32Array(await time.getData() as Float32Array);
        const frequencyValues = await frequency.getData() as Float32Array;
        for (const row of selected) {
          // Read one stem as views of the tensor instead of copying every spectrum.
          const spec = standaloneMask(frequencyValues, row)[0];
          const reconstructed = standaloneIspec(spec, size);
          for (let s = 0; s < size; s++) { values[row * 2 * size + s] += reconstructed.left[s]; values[(row * 2 + 1) * size + s] += reconstructed.right[s]; }
        }
      } else {
        if (result.stems.dims.join(',') !== `1,4,2,${size}`) throw new Error('Unexpected model output shape.');
        values = await result.stems.getData() as Float32Array;
      }
      for (let row = 0; row < selected.length; row++) for (let c = 0; c < 2; c++) {
        const offset = (selected[row] * 2 + c) * size;
        for (let s = 0; s < count; s++) {
          const value = values[offset + s];
          if (!Number.isFinite(value)) throw new Error('The model produced invalid samples. Reload this page and try again.');
          output[row][c][start + s] += value * window[s];
        }
      }
      for (let s = 0; s < count; s++) weights[start + s] += window[s];
    } finally { tensors.forEach(t => t.dispose()); Object.values(result).forEach(value => value.dispose()); }
    inferenceMs += performance.now() - before;
    progress({ stage: 'processing', progress: (index + 1) / starts.length, detail: `Separating segment ${index + 1} of ${starts.length}`, engine, etaSeconds: index >= 2 ? inferenceMs / (index + 1) * (starts.length - index - 1) / 1000 : undefined });
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  progress({ stage: 'reconstructing', progress: 0, detail: 'Reconstructing aligned stereo tracks…', engine });
  const tracks: Track[] = output.map((pair, row) => {
    for (let c = 0; c < 2; c++) for (let s = 0; s < length; s++) pair[c][s] = pair[c][s] / Math.max(weights[s], 1e-8) * std + mean;
    return { name: model.stems[selected[row]], channels: pair, peaks: makePeaks(pair) };
  });
  if (vocalOnly) {
    const instrumental = channels.map((channel, c) => {
      const residual = new Float32Array(length);
      for (let i = 0; i < length; i++) residual[i] = channel[i] - output[0][c][i];
      return residual;
    });
    tracks.push({ name: 'Instrumental', channels: instrumental, peaks: makePeaks(instrumental) });
  }
  return { tracks, metrics: { elapsedMs: performance.now() - started, inferenceMs, loadMs, engine, segments: starts.length,
    profile: settings.overlap === SEPARATION_PROFILE.overlap ? engine === 'WebGPU' ? SEPARATION_PROFILE.id : 'htdemucs-wasm-25-v1' : undefined,
    modelSha256: model.sha256, overlap: settings.overlap } };
}
