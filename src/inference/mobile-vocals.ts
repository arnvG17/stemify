import * as ort from 'onnxruntime-web/wasm';
import { MOBILE_VOCAL_SAMPLE_RATE, type CompactVocalModel, type Metrics, type Progress, type Track } from '../core/types';
import { loadModel } from '../models/cache';
import { MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL } from '../models/registry';
import { istft, reflectPad, stft } from '../vendor/demucs-web/fft.js';
import { makePeaks } from './segments';
import { createMdxEstimator, MDX_CORE, MDX_OVERLAP, shortenMdxGraph } from './mdx-vocals';

const FFT_SIZE = 4096;
const HOP_SIZE = 1024;
const BINS = FFT_SIZE / 2 + 1;
const FFT_SCALE = Math.sqrt(FFT_SIZE);
const CORE = 6 * MOBILE_VOCAL_SAMPLE_RATE;
const OVERLAP = Math.floor(MOBILE_VOCAL_SAMPLE_RATE / 4);
type OpenUnmixModel = Exclude<CompactVocalModel, 'mdx23c'>;
const OPEN_UNMIX_VARIANTS: Record<OpenUnmixModel, { name: string; profile: string }> = {
  'open-unmix': { name: 'Open-Unmix', profile: MOBILE_VOCALS_MODEL.id },
  'open-unmix-clean': { name: 'Open-Unmix · cleaner split', profile: 'umxhq-mobile-vocals-clean-v1' },
  'open-unmix-strong': { name: 'Open-Unmix · stronger reduction', profile: 'umxhq-mobile-vocals-strong-v1' },
};

function vocalMask(ratio: number, model: OpenUnmixModel) {
  const vocal = Math.max(0, Math.min(1, ratio));
  const backing = 1 - vocal;
  if (model === 'open-unmix-clean') {
    // Sharpen the complementary masks so low-confidence estimates contribute less spill.
    const voicePower = vocal * Math.sqrt(vocal), backingPower = backing * Math.sqrt(backing);
    return voicePower / (voicePower + backingPower);
  }
  return model === 'open-unmix-strong' ? vocal + 0.35 * vocal * backing : vocal;
}

function upsample(input: Float32Array) {
  const last = input.length - 1;
  const output = new Float32Array(input.length * 2);
  for (let i = 0; i <= last; i++) {
    output[2 * i] = input[i];
    // Interpolate the half-sample with a symmetric four-tap filter.
    output[2 * i + 1] = (9 * (input[i] + input[Math.min(last, i + 1)]) - input[Math.max(0, i - 1)] - input[Math.min(last, i + 2)]) / 16;
  }
  return output;
}

function downsample(input: Float32Array, start: number, count: number) {
  const output = new Float32Array(count);
  const last = input.length - 1;
  for (let i = 0; i < count; i++) {
    const center = 2 * (start + i);
    // Low-pass before decimation. Clamp taps at the edges of the song.
    const near = input[Math.max(0, center - 1)] + input[Math.min(last, center + 1)];
    const far = input[Math.max(0, center - 3)] + input[Math.min(last, center + 3)];
    output[i] = (16 * input[center] + 9 * near - far) / 32;
  }
  return output;
}

async function openSession(model: typeof MOBILE_VOCALS_MODEL | typeof MDX_VOCALS_MODEL, progress: (p: Progress) => void) {
  let bytes = await loadModel(model, progress, true);
  progress({ stage: 'initializing', progress: 0, detail: `Starting ${model.name}…` });
  if (model === MDX_VOCALS_MODEL) {
    // A model cache write can still be finishing with the verified original.
    bytes = bytes.slice();
    shortenMdxGraph(bytes);
  }
  const base = `${globalThis.location.origin}/runtime/ort-wasm-simd-threaded`;
  ort.env.wasm.wasmPaths = { mjs: `${base}.mjs`, wasm: `${base}.wasm` };
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.initTimeout = 90_000;
  return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'basic', enableCpuMemArena: false, enableMemPattern: false });
}

async function estimateWindow(session: ort.InferenceSession, channels: Float32Array[], readStart: number, readEnd: number, start: number, count: number, model: OpenUnmixModel) {
  const halfFft = FFT_SIZE / 2;
  const spectra = channels.map(channel => {
    const input = upsample(channel.subarray(readStart, readEnd));
    return stft(reflectPad(input, halfFft, halfFft), FFT_SIZE, HOP_SIZE);
  });
  const frames = spectra[0].numFrames, plane = BINS * frames;
  const magnitudes = new Float32Array(2 * plane);
  for (let channel = 0; channel < spectra.length; channel++) {
    const { real, imag } = spectra[channel];
    for (let frame = 0; frame < frames; frame++) for (let bin = 0; bin < BINS; bin++) {
      const index = frame * BINS + bin;
      // The FFT helper is normalized. UMX-HQ expects torch.stft magnitudes.
      magnitudes[channel * plane + bin * frames + frame] = Math.hypot(real[index], imag[index]) * FFT_SCALE;
    }
  }
  if (channels.length === 1) magnitudes.copyWithin(plane, 0, plane);

  const input = new ort.Tensor('float32', magnitudes, [1, 2, BINS, frames]);
  let outputs: Awaited<ReturnType<ort.InferenceSession['run']>> | undefined;
  try {
    outputs = await session.run({ magnitude: input });
    const output = outputs.vocals_magnitude;
    if (!output || output.dims.join(',') !== `1,2,${BINS},${frames}` || !(output.data instanceof Float32Array)) throw new Error('The mobile vocal model has an unexpected output shape.');
    const estimates = output.data;
    return spectra.map(({ real, imag }, channel) => {
      for (let frame = 0; frame < frames; frame++) for (let bin = 0; bin < BINS; bin++) {
        const source = frame * BINS + bin, target = channel * plane + bin * frames + frame;
        const estimate = channels.length === 1 ? (estimates[target] + estimates[target + plane]) * 0.5 : estimates[target];
        if (!Number.isFinite(estimate)) throw new Error('The mobile vocal model returned invalid audio.');
        const mask = vocalMask(estimate / Math.max(1e-8, magnitudes[target]), model);
        real[source] *= mask;
        imag[source] *= mask;
      }
      const length = 2 * (readEnd - readStart);
      const padded = istft(real, imag, frames, BINS, FFT_SIZE, HOP_SIZE, length + FFT_SIZE);
      return downsample(padded.subarray(halfFft, halfFft + length), start - readStart, count);
    });
  } finally {
    input.dispose();
    if (outputs) for (const tensor of Object.values(outputs)) tensor.dispose();
  }
}

export async function separateMobileVocals(channels: Float32Array[], modelKey: CompactVocalModel, progress: (p: Progress) => void): Promise<{ tracks: Track[]; metrics: Metrics }> {
  const started = performance.now();
  const mdx = modelKey === 'mdx23c', model = mdx ? MDX_VOCALS_MODEL : MOBILE_VOCALS_MODEL;
  const variant = mdx ? { name: 'MDX23C', profile: model.id } : OPEN_UNMIX_VARIANTS[modelKey];
  const engine = `${variant.name} · CPU (1 thread)`;
  const core = mdx ? MDX_CORE : CORE, overlap = mdx ? MDX_OVERLAP : OVERLAP, step = core - overlap;
  const session = await openSession(model, progress);
  const loadMs = performance.now() - started;
  const length = channels[0].length;
  const segments = 1 + Math.ceil(Math.max(0, length - core) / step);
  let inferenceMs = 0;
  let vocals: Float32Array[];
  try {
    if (!mdx && (session.inputNames.join(',') !== 'magnitude' || session.outputNames.join(',') !== 'vocals_magnitude')) throw new Error('The Open-Unmix model has an unexpected tensor contract.');
    const predict = modelKey === 'mdx23c' ? createMdxEstimator(session) : (input: Float32Array[], start: number, count: number) => {
      const readStart = Math.max(0, start - MOBILE_VOCAL_SAMPLE_RATE);
      const readEnd = Math.min(length, start + count + MOBILE_VOCAL_SAMPLE_RATE);
      return estimateWindow(session, input, readStart, readEnd, start, count, modelKey);
    };
    vocals = channels.map(() => new Float32Array(length));
    for (let segment = 0; segment < segments; segment++) {
      progress({ stage: 'processing', progress: segment / segments, etaSeconds: segment ? inferenceMs / segment * (segments - segment) / 1000 : undefined, detail: `Separating section ${segment + 1} of ${segments}…`, engine });
      const before = performance.now();
      const start = segment * step, count = Math.min(core, length - start);
      const estimate = await predict(channels, start, count);
      for (let c = 0; c < vocals.length; c++) {
        if (segment === 0) vocals[c].set(estimate[c], start);
        else {
          for (let i = 0; i < overlap; i++) {
            const mix = (i + 1) / (overlap + 1);
            vocals[c][start + i] = vocals[c][start + i] * (1 - mix) + estimate[c][i] * mix;
          }
          vocals[c].set(estimate[c].subarray(overlap), start + overlap);
        }
      }
      inferenceMs += performance.now() - before;
    }
  } finally { await session.release(); }

  progress({ stage: 'reconstructing', progress: 1, detail: 'Preparing vocals and instrumental…', engine });
  // The worker owns these transferred channels. Reuse them for the complement.
  for (let c = 0; c < channels.length; c++) for (let i = 0; i < length; i++) channels[c][i] -= vocals[c][i];
  return {
    tracks: [{ name: 'Vocals', channels: vocals, peaks: makePeaks(vocals) }, { name: 'Instrumental', channels, peaks: makePeaks(channels) }],
    metrics: { elapsedMs: performance.now() - started, inferenceMs, loadMs, engine, segments, profile: variant.profile, modelSha256: model.sha256 },
  };
}
