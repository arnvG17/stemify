import { Tensor, type InferenceSession } from 'onnxruntime-web/wasm';
import { mixedRadixFft } from '../dsp/mixed-radix-fft';
import { getHannWindow } from '../vendor/demucs-web/fft.js';

// At 22.05 kHz these have the same physical window, hop, and bin spacing as
// the model's 6144-point, 1024-hop transform at 44.1 kHz.
const FFT = 3072, HOP = 512, FRAMES = 64, BINS = 2048;
const PLANE = BINS * FRAMES, HALF_FFT = FFT / 2;
const PAD = 8 * HOP;
export const MDX_CORE = (FRAMES - 1) * HOP - 2 * PAD;
export const MDX_OVERLAP = 4 * HOP;

/** Narrow the verified graph's time axis without copying or changing its weights. */
export function shortenMdxGraph(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The pinned graph has four int64 reshape constants and two protobuf I/O
  // dimension values containing the fixed frame count. Keep each field size
  // intact so the surrounding protobuf lengths and all weights stay valid.
  const reshapes = [116, 300, 170639, 170862];
  const dimensions = [24030019, 24030055];
  if (!reshapes.every(offset => view.getBigInt64(offset, true) === 256n) ||
      !dimensions.every(offset => view.getUint16(offset, true) === 0x0280)) throw new Error('The MDX23C model could not be prepared for short sections.');
  for (const offset of reshapes) view.setBigInt64(offset, BigInt(FRAMES), true);
  for (const offset of dimensions) {
    view.setUint8(offset, 0x80 | (FRAMES & 0x7f));
    view.setUint8(offset + 1, FRAMES >> 7);
  }
}

function reflectedIndex(index: number, length: number) {
  if (index >= 0 && index < length) return index;
  if (length === 1) return 0;
  const period = 2 * (length - 1);
  const offset = ((index % period) + period) % period;
  return Math.min(offset, period - offset);
}

export function createMdxEstimator(session: InferenceSession) {
  if (session.inputNames.join(',') !== 'input' || session.outputNames.join(',') !== 'output') throw new Error('The MDX23C model has an unexpected tensor contract.');
  const transform = mixedRadixFft(FFT), hann = getHannWindow(FFT), frame = new Float32Array(FFT);
  const packed = new Float32Array(4 * PLANE);

  return async (channels: Float32Array[], start: number, count: number) => {
    const mono = channels.length === 1;
    for (let channel = 0; channel < channels.length; channel++) {
      const samples = channels[channel], offset = channel * 2 * PLANE;
      for (let f = 0; f < FRAMES; f++) {
        const frameStart = start - PAD + f * HOP - HALF_FFT;
        for (let i = 0; i < FFT; i++) frame[i] = samples[reflectedIndex(frameStart + i, samples.length)] * hann[i];
        transform.forward(frame);
        for (let bin = 0; bin <= HALF_FFT; bin++) {
          const index = offset + bin * FRAMES + f;
          const scale = bin === HALF_FFT ? 1 : 2;
          packed[index] = transform.real[bin] * scale;
          packed[index + PLANE] = transform.imag[bin] * scale;
        }
      }
    }
    if (mono) packed.copyWithin(2 * PLANE, 0, 2 * PLANE);

    const input = new Tensor('float32', packed, [1, 4, BINS, FRAMES]);
    let outputs: Awaited<ReturnType<InferenceSession['run']>> | undefined;
    try {
      outputs = await session.run({ input });
      const output = outputs.output;
      if (!output || output.dims.join(',') !== `1,4,${BINS},${FRAMES}` || !(output.data instanceof Float32Array)) throw new Error('The MDX23C model has an unexpected output shape.');
      const estimated = output.data;
      const weights = new Float32Array(count);
      return channels.map((_, channel) => {
        const vocals = new Float32Array(count), offset = channel * 2 * PLANE;
        for (let f = 0; f < FRAMES; f++) {
          const frameStart = f * HOP - HALF_FFT - PAD;
          const from = Math.max(0, -frameStart), to = Math.min(FFT, count - frameStart);
          if (from >= to) continue;
          for (let bin = 0; bin <= HALF_FFT; bin++) {
            const index = offset + bin * FRAMES + f;
            const real = estimated[index], imag = estimated[index + PLANE];
            const scale = bin === HALF_FFT ? 1 : 0.5;
            transform.real[bin] = mono ? ((real + estimated[index + 2 * PLANE]) * 0.5) * scale : real * scale;
            transform.imag[bin] = mono ? ((imag + estimated[index + 3 * PLANE]) * 0.5) * scale : imag * scale;
            if (!Number.isFinite(transform.real[bin]) || !Number.isFinite(transform.imag[bin])) throw new Error('The MDX23C model returned invalid audio.');
          }
          transform.inverse(frame);
          for (let i = from; i < to; i++) {
            const index = frameStart + i;
            vocals[index] += frame[i] * hann[i];
            if (channel === 0) weights[index] += hann[i] * hann[i];
          }
        }
        for (let i = 0; i < count; i++) vocals[i] /= Math.max(weights[i], 1e-8);
        return vocals;
      });
    } finally {
      input.dispose();
      if (outputs) for (const value of Object.values(outputs)) value.dispose();
    }
  };
}
