import * as fullRate from './spleeter-hq';
import * as ort from 'onnxruntime-web/wasm';
import { MOBILE_VOCAL_SAMPLE_RATE, type CompactVocalModel, type Metrics, type Progress, type Track } from '../core/types';
import { loadModel } from '../models/cache';
import { SPLEETER_MODELS, type ModelAsset, MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL } from '../models/registry';
import { istft, reflectPad, stft } from '../vendor/demucs-web/fft.js';
import { makePeaks } from './segments';
import { createMdxEstimator, MDX_CORE, MDX_OVERLAP, shortenMdxGraph } from './mdx-vocals';

import { shortenSpleeter, spleeterEstimator, SPLEETER_CORE, SPLEETER_OVERLAP } from './spleeter';
import { reduceSpill } from './isolation';
import { checkpoints } from './checkpoints';
import { withDeadline } from '../core/deadline';

const FFT_SIZE = 4096;
const HOP_SIZE = 1024;
const BINS = FFT_SIZE / 2 + 1;
const FFT_SCALE = Math.sqrt(FFT_SIZE);
const CORE = 6 * MOBILE_VOCAL_SAMPLE_RATE;
const OVERLAP = Math.floor(MOBILE_VOCAL_SAMPLE_RATE / 4);
type OpenUnmixModel = Exclude<CompactVocalModel, 'mdx23c' | 'blend' | 'spleeter'>;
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

async function openSession(model: ModelAsset, progress: (p: Progress) => void, hq = false) {
  let bytes = await loadModel(model, progress, true);
  progress({ stage: 'initializing', progress: 0, detail: `Starting ${model.name}…` });
  if (model === MDX_VOCALS_MODEL) {
    // A model cache write can still be finishing with the verified original.
    bytes = bytes.slice();
    shortenMdxGraph(bytes);
  }
  if (!hq && SPLEETER_MODELS.some(m => m === model)) {
    bytes = bytes.slice();
    shortenSpleeter(bytes);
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

export async function separateMobileVocals(channels: Float32Array[], modelKey: CompactVocalModel, progress: (p: Progress) => void, secret?: string, deadline?: number, extraIsolation = false, stronger = false): Promise<{ tracks: Track[]; metrics: Metrics }> {
  const started = performance.now(), length = channels[0].length;
  const hq = modelKey === 'spleeter', blend = modelKey === 'blend';
  const first = blend ? 'open-unmix-clean' : hq ? 'open-unmix' : modelKey;
  const rateHz = hq ? 44100 : MOBILE_VOCAL_SAMPLE_RATE;
  const mdx = first === 'mdx23c', model = hq ? SPLEETER_MODELS[0] : mdx ? MDX_VOCALS_MODEL : MOBILE_VOCALS_MODEL;
  let variant = hq ? { name: 'Spleeter', profile: 'spleeter-2stems-v1' } : blend ? { name: 'Open-Unmix + Spleeter', profile: 'blend-mobile-v1' }
    : mdx ? { name: 'MDX23C', profile: model.id } : OPEN_UNMIX_VARIANTS[first];
  let engine = variant.name + ' · CPU (1 thread)';
  const resume = await withDeadline(checkpoints(secret, channels), 2500, 'Cache unavailable').catch(() => undefined);
  let inferenceMs = 0, loadMs = 0, segments = 0, processed = 0, restoredSegments = 0;
  const vocals = channels.map(() => new Float32Array(length));
  const passes = blend ? 2 : 1;
  const firstWeight = blend ? .4 : 1;
  for (let pass = 0; pass < passes; pass++) {
    // Pass one is itself a full-quality compact result. If a second pass
    // would miss the target, finish the entire song with that estimate.
    if (pass && deadline && Date.now() + inferenceMs * 2 + 8000 > deadline) {
      for (const channel of vocals) for (let i = 0; i < channel.length; i++) channel[i] /= firstWeight;
      variant = OPEN_UNMIX_VARIANTS['open-unmix-clean'];
      engine = variant.name + ' · CPU (1 thread)';
      break;
    }
    const passWeight = pass ? 1 - firstWeight : firstWeight;
    const loadStart = performance.now();
    const core = hq ? fullRate.SPLEETER_CORE : pass ? SPLEETER_CORE : mdx ? MDX_CORE : CORE;
    const overlap = hq ? fullRate.SPLEETER_OVERLAP : pass ? SPLEETER_OVERLAP : mdx ? MDX_OVERLAP : OVERLAP;
    const step = core - overlap, total = 1 + Math.ceil(Math.max(0, length - core) / step);
    segments += total;
    const loading = (index: number) => (p: Progress) => progress(hq && p.stage === 'downloading'
      ? { ...p, progress: (index + p.progress) / 2, detail: SPLEETER_MODELS[index].name + ' ' + p.detail } : p);
    const session = await openSession(pass ? SPLEETER_MODELS[0] : model, loading(0), hq);
    let backing: ort.InferenceSession | undefined;
    try {
      if (hq || pass) backing = await openSession(SPLEETER_MODELS[1], loading(1), hq);
      loadMs += performance.now() - loadStart;
      if (!hq && !pass && !mdx && (session.inputNames.join() !== 'magnitude' || session.outputNames.join() !== 'vocals_magnitude'))
        throw new Error('The Open-Unmix model has an unexpected tensor contract.');
      const predict = hq ? fullRate.createSpleeterEstimator(session, backing!, stronger) : backing ? spleeterEstimator(session, backing) : first === 'mdx23c' ? createMdxEstimator(session)
        : (input: Float32Array[], start: number, count: number) => estimateWindow(session, input,
          Math.max(0, start - MOBILE_VOCAL_SAMPLE_RATE), Math.min(length, start + count + MOBILE_VOCAL_SAMPLE_RATE), start, count, stronger && !blend ? 'open-unmix-strong' : first);
      let average = 0, current = 0;
      for (let segment = 0; segment < total; segment++) {
        const start = segment * step, count = Math.min(core, length - start);
        const rate = processed ? inferenceMs / 1000 * rateHz / processed * (blend && !pass ? 3 : passes) : undefined;
        progress({ stage: 'processing', progress: (pass + segment / total) / passes, engine,
          etaSeconds: average ? average * (total - segment + (blend && !pass ? 2 * total : 0)) / 1000 + (blend && !pass ? 8 : 1) : undefined,
          secondsPerSecond: current >= 2 ? rate : undefined,
          detail: `Separating section ${segment + 1} of ${total}…` });
        const before = performance.now();
        const compute = () => predict(channels, start, count);
        const { output, restored } = resume ? await resume((hq ? 'hq' : pass ? 'spleeter' : first) + (stronger ? '-strong-' : '-') + segment, count, compute)
          : { output: await compute(), restored: false };
        // Accumulate both fades in place. The second pass needs no additional
        // song-length buffer and the first session is already released.
        for (let c = 0; c < vocals.length; c++) {
          const dest = vocals[c], samples = output[c];
          for (let i = 0; i < count; i++) {
            const fade = segment && i < overlap ? (i + 1) / (overlap + 1)
              : segment + 1 < total && i >= step ? (core - i) / (overlap + 1) : 1;
            dest[start + i] += samples[i] * fade * passWeight;
          }
        }
        if (restored) restoredSegments++;
        else {
          const ms = performance.now() - before;
          inferenceMs += ms;
          processed += segment + 1 === total ? count : step;
          average = current++ ? .7 * average + .3 * ms : ms;
        }
      }
    } finally { await session.release(); await backing?.release(); }
  }

  progress({ stage: 'reconstructing', progress: 0, detail: 'Preparing vocals and instrumental…', engine });
  for (let c = 0; c < channels.length; c++) for (let i = 0; i < length; i++) channels[c][i] -= vocals[c][i];
  if (extraIsolation) {
    const cleanupStart = performance.now();
    reduceSpill(vocals, channels, fraction => {
      progress({ stage: 'reconstructing', progress: fraction, detail: 'Reducing spill in both tracks…', engine,
        etaSeconds: (performance.now() - cleanupStart) / 1000 * (1 - fraction) / fraction });
    });
  }
  return {
    tracks: [{ name: 'Vocals', channels: vocals, peaks: makePeaks(vocals) }, { name: 'Instrumental', channels, peaks: makePeaks(channels) }],
    metrics: { stronger, ...(hq ? { backingSha256: SPLEETER_MODELS[1].sha256 } : {}), elapsedMs: performance.now() - started, inferenceMs, loadMs, engine, segments, restoredSegments, extraIsolation, profile: variant.profile, modelSha256: model.sha256 },
  };
}
