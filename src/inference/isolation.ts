import { stft, istft } from '../vendor/demucs-web/fft.js';

const FFT = 2048, HOP = 512, BINS = FFT / 2 + 1;
const BLOCK = 128 * HOP, CONTEXT = 6 * HOP;

function analyze(samples: Float32Array, previous: Float32Array, start: number, count: number) {
  // Read the untouched left margin that was saved before the previous write.
  // Extra context covers every overlapping frame and its two neighbors.
  const padded = new Float32Array(count + 2 * CONTEXT);
  const period = Math.max(1, 2 * (samples.length - 1));
  for (let i = 0; i < padded.length; i++) {
    const folded = Math.abs(start + i - CONTEXT) % period;
    const index = Math.min(folded, period - folded);
    padded[i] = index < start ? previous[CONTEXT + index - start] : samples[index];
  }
  if (count === BLOCK) previous.set(samples.subarray(start + count - CONTEXT, start + count));
  return stft(padded, FFT, HOP);
}

type Spectrum = ReturnType<typeof stft>;

// Pool energy across stereo to keep the stereo image stable. Three frames
// and three bins smooth the decisions without blurring an entire note.
function power(spectra: Spectrum[]) {
  const energy = new Float32Array(spectra[0].real.length);
  for (const { real, imag } of spectra) {
    for (let i = 0; i < energy.length; i++) energy[i] += real[i] ** 2 + imag[i] ** 2;
  }
  const pooled = new Float32Array(energy.length);
  for (let i = BINS; i < energy.length - BINS; i++) {
    const band = i % BINS;
    for (let j = band ? i - 1 : i; j <= (band === BINS - 1 ? i : i + 1); j++)
      pooled[i] += energy[j - BINS] + energy[j] + energy[j + BINS];
  }
  return pooled;
}

function writeTrack(dest: Float32Array[], spectra: Spectrum[], own: Float32Array, other: Float32Array, start: number, count: number) {
  for (let channel = 0; channel < dest.length; channel++) {
    const { real, imag, numFrames } = spectra[channel];
    for (let i = 0; i < own.length; i++) {
      const share = other[i] / (own[i] + other[i] + 1e-16);
      const gain = 1 - .75 * share * share;
      real[i] *= gain;
      imag[i] *= gain;
    }
    const output = istft(real, imag, numFrames, BINS, FFT, HOP);
    dest[channel].set(output.subarray(CONTEXT, CONTEXT + count), start);
  }
}

/** Suppress quiet spill independently. The suppressed part is deliberately
 * not put into the other track. Turn this off for exact mix reconstruction. */
export function reduceSpill(vocals: Float32Array[], backing: Float32Array[], update: (fraction: number) => void) {
  const length = vocals[0].length;
  const voiceTail = vocals.map(() => new Float32Array(CONTEXT));
  const musicTail = backing.map(() => new Float32Array(CONTEXT));
  for (let start = 0; start < length; start += BLOCK) {
    const count = Math.min(BLOCK, length - start);
    const v = vocals.map((c, i) => analyze(c, voiceTail[i], start, count));
    const b = backing.map((c, i) => analyze(c, musicTail[i], start, count));
    const voice = power(v), music = power(b);
    writeTrack(vocals, v, voice, music, start, count);
    writeTrack(backing, b, music, voice, start, count);
    update((start + count) / length);
  }
}
