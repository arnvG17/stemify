import { Tensor, type InferenceSession } from 'onnxruntime-web/wasm';
import { stft, istft } from '../vendor/demucs-web/fft.js';

// One split per call keeps the working set independent of song length.
const FFT = 4096, HOP = 1024, FRAMES = 512, BINS = 1024;
const PLANE = FRAMES * BINS;
// Favor removing uncertain vocal bins in karaoke. Keep the mask soft so that
// the two tracks still sum to the source without abrupt frequency cutoffs below 11 kHz.
const BALANCED_BIAS = 1.3, STRONG_BIAS = 1.65;
const CONTEXT = 48 * HOP + FFT / 2;
const WINDOW = (FRAMES - 1) * HOP + FFT;
export const SPLEETER_CORE = WINDOW - 2 * CONTEXT;
export const SPLEETER_OVERLAP = 16 * HOP;

function spectrum(samples: Float32Array, start: number) {
  const window = new Float32Array(WINDOW);
  const period = 2 * (samples.length - 1);
  for (let i = 0; i < WINDOW; i++) {
    const pos = start + i - CONTEXT;
    // Mirror at song boundaries, including clips shorter than the context.
    const j = period ? Math.abs(pos) % period : 0;
    window[i] = samples[Math.min(j, period - j)];
  }
  return stft(window, FFT, HOP);
}

async function predict(session: InferenceSession, input: Tensor) {
  const { y } = await session.run({ x: input }, ['y']);
  if (!y || y.dims.join(',') !== input.dims.join(',') || !(y.data instanceof Float32Array)) {
    y?.dispose();
    throw new Error('Unexpected Spleeter output.');
  }
  return y;
}

export function createSpleeterEstimator(voice: InferenceSession, backing: InferenceSession, stronger = false) {
  const bias = stronger ? STRONG_BIAS : BALANCED_BIAS;
  const packed = new Float32Array(2 * PLANE);
  return async (channels: Float32Array[], start: number, count: number) => {
    const spectra = channels.map(samples => spectrum(samples, start));
    for (const [channel, { real, imag, numBins }] of spectra.entries()) {
      for (let frame = 0; frame < FRAMES; frame++) {
        for (let k = 0; k < BINS; k++) {
          const i = frame * numBins + k;
          packed[channel * PLANE + frame * BINS + k] = Math.sqrt((real[i] ** 2 + imag[i] ** 2) * FFT);
        }
      }
    }
    if (channels.length === 1) packed.copyWithin(PLANE, 0, PLANE);
    const input = new Tensor('float32', packed, [2, 1, FRAMES, BINS]);
    let vocal: Tensor | undefined, instrumental: Tensor | undefined;
    try {
      // Share the input and run sequentially so the two networks can reuse WASM memory.
      vocal = await predict(voice, input);
      instrumental = await predict(backing, input);
      const v = vocal.data as Float32Array, b = instrumental.data as Float32Array;
      return spectra.map(({ real, imag, numBins }, channel) => {
        for (let frame = 0; frame < FRAMES; frame++) {
          const offset = frame * numBins;
          for (let k = 0; k < BINS; k++) {
            const j = channel * PLANE + frame * BINS + k;
            const a = channels.length === 1 ? (v[j] + v[j + PLANE]) / 2 : v[j];
            const c = channels.length === 1 ? (b[j] + b[j + PLANE]) / 2 : b[j];
            const av = bias * a * Math.sqrt(a), bv = c * Math.sqrt(c);
            const mask = av / Math.max(1e-14, av + bv);
            if (!Number.isFinite(mask)) throw new Error('Spleeter returned invalid audio.');
            real[offset + k] *= mask;
            imag[offset + k] *= mask;
          }
          // The model has no estimates above 11 kHz. Keep that band in the backing.
          real.fill(0, offset + BINS, offset + numBins);
          imag.fill(0, offset + BINS, offset + numBins);
        }
        return istft(real, imag, FRAMES, numBins, FFT, HOP).subarray(CONTEXT, CONTEXT + count);
      });
    } finally {
      input.dispose();
      vocal?.dispose();
      instrumental?.dispose();
    }
  };
}
