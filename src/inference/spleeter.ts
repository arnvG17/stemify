import * as ort from 'onnxruntime-web/wasm';
import { stft, istft } from '../vendor/demucs-web/fft.js';
import { SPLEETER_MODELS } from '../models/registry';

const HOP = 512, FFT = 2048, FRAMES = 128, BINS = 1024;
const PLANE = BINS * FRAMES, PAD = 17 * HOP;
export const SPLEETER_CORE = 96 * HOP, SPLEETER_OVERLAP = 8 * HOP;

// The pinned graphs are fully convolutional. Reduce the declared input time
// dimension from 512 to 128 only on a private copy of the verified bytes.
export function shortenSpleeter(bytes: Uint8Array) {
  const pos = 39318080;
  if (!SPLEETER_MODELS.some(m => m.bytes === bytes.length) || bytes[pos - 2] !== 8 || bytes[pos - 1] !== 128 || bytes[pos] !== 4)
    throw new Error('Unexpected Spleeter window size.');
  bytes[pos] = 1;
}

function spectrum(channel: Float32Array, start: number) {
  const signal = new Float32Array((FRAMES - 1) * HOP + FFT);
  const period = Math.max(1, 2 * (channel.length - 1));
  for (let i = 0; i < signal.length; i++) {
    const index = Math.abs(start - PAD + i) % period;
    signal[i] = channel[Math.min(index, period - index)];
  }
  return stft(signal, FFT, HOP);
}

async function estimate(session: ort.InferenceSession, input: ort.Tensor) {
  const output = await session.run({ x: input });
  try {
    if (output.y?.dims.join() !== '2,1,128,1024' || !(output.y.data instanceof Float32Array))
      throw new Error('Unexpected Spleeter output.');
    return output.y.data.slice();
  } finally { Object.values(output).forEach(t => t.dispose()); }
}

export function spleeterEstimator(voice: ort.InferenceSession, music: ort.InferenceSession) {
  const features = new Float32Array(2 * PLANE);
  return async (channels: Float32Array[], start: number, count: number) => {
    const spectra = channels.map(c => spectrum(c, start));
    // Half the normal FFT and hop at half rate keeps time/frequency spacing.
    // Restore the unnormalized 4096-point magnitude scale for both networks.
    for (const [c, { real, imag }] of spectra.entries()) {
      for (let i = 0; i < PLANE; i++) {
        const j = i + (i >> 10);
        features[c * PLANE + i] = Math.hypot(real[j], imag[j]) * 2 * Math.sqrt(FFT);
      }
    }
    if (channels.length === 1) features.copyWithin(PLANE, 0, PLANE);
    const input = new ort.Tensor('float32', features, [2, 1, FRAMES, BINS]);
    try {
      const v = await estimate(voice, input), b = await estimate(music, input);
      return spectra.map(({ real, imag }, c) => {
        for (let frame = 0; frame < FRAMES; frame++) {
          for (let bin = 0; bin <= BINS; bin++) {
            const i = c * PLANE + frame * BINS + Math.min(BINS - 1, bin);
            const j = frame * (BINS + 1) + bin;
            const mask = v[i] ** 2 / (v[i] ** 2 + b[i] ** 2 + 1e-10);
            if (!Number.isFinite(mask)) throw new Error('Invalid Spleeter estimate.');
            real[j] *= mask;
            imag[j] *= mask;
          }
        }
        return istft(real, imag, FRAMES, BINS + 1, FFT, HOP).slice(PAD, PAD + count);
      });
    } finally { input.dispose(); }
  };
}
