import type * as Ort from 'onnxruntime-web/webgpu';
import { loadModel } from '../models/cache';
import { STUDIO_VOCALS_MODEL } from '../models/registry';
import type { Metrics, Progress, Settings, Track } from '../core/types';
import { mixedRadixFft } from '../dsp/mixed-radix-fft';
import { getHannWindow } from '../vendor/demucs-web/fft.js';
import { makePeaks, segmentStarts } from './segments';
import { loadRuntimeBinary } from './runtime';
import { GpuInferenceError } from './errors';

type Runtime = typeof import('onnxruntime-web/webgpu');

const FFT = 7680, HOP = 1024, FRAMES = 128, BINS = 3072;
const CORE = (FRAMES - 1) * HOP - FFT, OVERLAP = CORE / 4;
const PLANE = BINS * FRAMES, COMPENSATE = 1.009;

/** Applied only after the original model's size and SHA-256 are verified.
 * The two declared time dimensions change; every weight and operator is intact. */
export function prepareVocalWindow(bytes: Uint8Array): void {
  const offsets = [66759163, 66759209];
  if (bytes.byteLength !== STUDIO_VOCALS_MODEL.bytes || offsets.some(offset => bytes[offset - 1] !== 0x80 || bytes[offset] !== 2)) throw new Error('The vocal model has an unexpected shape.');
  for (const offset of offsets) bytes[offset] = 1;
}
const reflect = (index: number, length: number) => {
  if (index >= 0 && index < length) return index;
  if (length === 1) return 0;
  const period = 2 * (length - 1), value = ((index % period) + period) % period;
  return Math.min(value, period - value);
};

async function createSession(settings: Settings, progress: (p: Progress) => void, mobile: boolean, ort: Runtime) {
  let bytes = await loadModel(STUDIO_VOCALS_MODEL, progress, mobile);
  // An OPFS cache write that timed out can still own the original buffer.
  bytes = bytes.slice(); prepareVocalWindow(bytes);
  const backend = settings.backend === 'webgpu' ? 'webgpu' : 'wasm';
  const base = `${globalThis.location.origin}/runtime/ort-wasm-simd-threaded`;
  if (backend === 'wasm') {
    ort.env.wasm.wasmPaths = { mjs: `${base}.mjs`, wasm: `${base}.wasm` };
    ort.env.wasm.wasmBinary = undefined;
  } else {
    ort.env.wasm.wasmPaths = { mjs: `${base}.asyncify.mjs` };
    ort.env.wasm.wasmBinary = await loadRuntimeBinary();
  }
  const memoryGiB = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const threads = backend === 'wasm' && globalThis.crossOriginIsolated && navigator.hardwareConcurrency >= 4 && (memoryGiB === undefined || memoryGiB > 2) ? 2 : 1;
  ort.env.wasm.numThreads = threads; ort.env.wasm.proxy = false; ort.env.wasm.initTimeout = 90_000;
  progress({ stage: 'initializing', progress: 0, detail: 'Preparing vocal separation…' });
  try {
    const session = await ort.InferenceSession.create(bytes, { executionProviders: [backend], graphOptimizationLevel: 'basic', enableCpuMemArena: false, enableMemPattern: false });
    if (session.inputNames.join(',') !== 'input' || session.outputNames.join(',') !== 'output') { await session.release(); throw new Error('The vocal model has an unexpected tensor contract.'); }
    return { session, engine: backend === 'webgpu' ? 'WebGPU' : `CPU · WASM (${threads} thread${threads === 1 ? '' : 's'})` };
  } catch (error) {
    if (backend === 'webgpu') throw new GpuInferenceError(error instanceof Error ? error.message : 'Vocal separation could not start on the GPU.');
    throw error;
  }
}

/**
 * Suppress quiet remnants only where one source dominates the surrounding
 * spectrum. Share one decision across stereo, real and imaginary components.
 * Five bins by five frames cover about 29 Hz and 116 ms. Reuse the scratch
 * planes across sections so working memory stays independent of song length.
 */
export function makeBleedFilter(bins: number, frames: number) {
  const plane = bins * frames;
  const eighthPower = (x: number) => {
    const square = x * x, fourth = square * square;
    return fourth * fourth;
  };
  const vocal = new Float32Array(plane), backing = new Float32Array(plane);
  return (mix: Float32Array, estimate: Float32Array) => {
    for (let i = 0; i < plane; i++) {
      let voice = 0, music = 0;
      for (let k = i; k < 4 * plane; k += plane) {
        const v = estimate[k] * COMPENSATE, b = mix[k] - v;
        voice += v * v;
        music += b * b;
      }
      vocal[i] = voice;
      backing[i] = music;
    }
    for (let bin = 0; bin < bins; bin++) {
      const first = Math.max(0, bin - 2) * frames;
      const last = Math.min(bins, bin + 3) * frames;
      for (let f = 0; f < frames; f++) {
        let v = 0, b = 0;
        for (let row = first; row < last; row += frames) {
          const stop = row + Math.min(frames, f + 3);
          for (let j = row + Math.max(0, f - 2); j < stop; j++) {
            v += vocal[j];
            b += backing[j];
          }
        }
        // A smooth knee leaves shared harmonics close to the model estimate.
        const ratio = v / (v + b + 1e-14);
        const suppress = .35 * eighthPower(1 - ratio);
        const recover = .2 * eighthPower(ratio);
        for (let k = bin * frames + f; k < 4 * plane; k += plane) {
          const residual = mix[k] / COMPENSATE - estimate[k];
          estimate[k] += recover * residual - suppress * estimate[k];
        }
      }
    }
  };
}

export function vocalEstimator(session: Pick<Ort.InferenceSession, 'run'>, ort: Runtime) {
  const transform = mixedRadixFft(FFT), hann = getHannWindow(FFT), frame = new Float32Array(FFT);
  const packed = new Float32Array(4 * PLANE);
  const reduceBleed = makeBleedFilter(BINS, FRAMES);
  return async (channels: Float32Array[], start: number, count: number): Promise<Float32Array[]> => {
    const length = channels[0].length;
    for (let c = 0; c < 2; c++) for (let f = 0; f < FRAMES; f++) {
      const offset = c * 2 * PLANE + f, sample = start - FFT + f * HOP;
      for (let i = 0; i < FFT; i++) frame[i] = channels[c][reflect(sample + i, length)] * hann[i];
      transform.forward(frame);
      for (let bin = 0; bin < BINS; bin++) {
        packed[offset + bin * FRAMES] = bin < 3 ? 0 : transform.real[bin];
        packed[offset + PLANE + bin * FRAMES] = bin < 3 ? 0 : transform.imag[bin];
      }
    }
    const input = new ort.Tensor('float32', packed, [1, 4, BINS, FRAMES]);
    let outputs: Record<string, Ort.Tensor> | undefined;
    try {
      outputs = await session.run({ input });
      const output = outputs.output;
      if (!output || output.dims.join(',') !== `1,4,${BINS},${FRAMES}`) throw new Error('The vocal model returned an unexpected shape.');
      const values = await output.getData();
      if (!(values instanceof Float32Array)) throw new Error('The vocal model returned an unexpected audio type.');
      reduceBleed(packed, values);
      const weights = new Float32Array(count);
      return channels.map((_, c) => {
        const samples = new Float32Array(count), offset = c * 2 * PLANE;
        for (let f = 0; f < FRAMES; f++) {
          const from = f * HOP - FFT, first = Math.max(0, -from), last = Math.min(FFT, count - from);
          if (first >= last) continue;
          transform.real.fill(0); transform.imag.fill(0);
          for (let bin = 0; bin < BINS; bin++) {
            const real = values[offset + bin * FRAMES + f], imag = values[offset + PLANE + bin * FRAMES + f];
            if (!Number.isFinite(real) || !Number.isFinite(imag)) throw new Error('The vocal model returned invalid audio.');
            transform.real[bin] = real; transform.imag[bin] = imag;
          }
          transform.inverse(frame);
          for (let i = first; i < last; i++) {
            const index = from + i; samples[index] += frame[i] * hann[i];
            if (c === 0) weights[index] += hann[i] * hann[i];
          }
        }
        for (let i = 0; i < count; i++) samples[i] = samples[i] / Math.max(weights[i], 1e-8) * COMPENSATE;
        return samples;
      });
    } finally { input.dispose(); if (outputs) Object.values(outputs).forEach(tensor => tensor.dispose()); }
  };
}

/** Same full-resolution model, context and overlap on phones and desktops. */
export async function separateStudioVocals(channels: Float32Array[], settings: Settings, progress: (p: Progress) => void, mobile = false, ort: Runtime): Promise<{ tracks: Track[]; metrics: Metrics }> {
  if (channels.length !== 2 || !channels[0].length || channels[0].length !== channels[1].length) throw new Error('Choose a mono or stereo recording.');
  const started = performance.now(), { session, engine } = await createSession(settings, progress, mobile, ort);
  const loadMs = performance.now() - started, length = channels[0].length;
  const starts = segmentStarts(length, CORE, .25), vocals = channels.map(() => new Float32Array(length));
  let inferenceMs = 0;
  try {
    const estimate = vocalEstimator(session, ort);
    for (let j = 0; j < starts.length; j++) {
      progress({ stage: 'processing', progress: j / starts.length, detail: `Separating section ${j + 1} of ${starts.length}…`, engine,
        etaSeconds: j > 0 ? inferenceMs / j * (starts.length - j) / 1000 : undefined });
      const before = performance.now(), start = starts[j], count = Math.min(CORE, length - start);
      const result = await estimate(channels, start, count);
      for (let c = 0; c < 2; c++) {
        if (!j) vocals[c].set(result[c], start);
        else {
          for (let i = 0; i < OVERLAP; i++) {
            const mix = (i + 1) / (OVERLAP + 1);
            vocals[c][start + i] = vocals[c][start + i] * (1 - mix) + result[c][i] * mix;
          }
          vocals[c].set(result[c].subarray(OVERLAP), start + OVERLAP);
        }
      }
      inferenceMs += performance.now() - before;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  } catch (error) {
    if (engine === 'WebGPU') throw new GpuInferenceError(error instanceof Error ? error.message : 'GPU separation stopped.');
    throw error;
  } finally { await session.release(); }
  progress({ stage: 'reconstructing', progress: 0, detail: 'Finishing your tracks…', engine });
  // Input PCM belongs to this worker. Reuse it for the complementary stem.
  for (let c = 0; c < 2; c++) for (let i = 0; i < length; i++) channels[c][i] -= vocals[c][i];
  const tracks = [{ name: 'Vocals', channels: vocals, peaks: makePeaks(vocals) }, { name: 'Instrumental', channels, peaks: makePeaks(channels) }];
  return { tracks, metrics: { elapsedMs: performance.now() - started, inferenceMs, loadMs, engine, segments: starts.length,
    profile: STUDIO_VOCALS_MODEL.id + '-clean', modelSha256: STUDIO_VOCALS_MODEL.sha256, overlap: .25 } };
}
