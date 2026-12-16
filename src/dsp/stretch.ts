import type { Settings } from '../core/types';
interface Kernel {
  HEAP8: Int8Array;
  _presetDefault(channels: number, sampleRate: number): void;
  _setBuffers(channels: number, length: number): number;
  _inputLatency(): number; _outputLatency(): number;
  _setTransposeSemitones(semitones: number, tonality: number): void;
  _process(inputSamples: number, outputSamples: number): void;
  _seek(inputSamples: number, rate: number): void;
  _reset(): void;
}
export async function stretchAudio(channels: Float32Array[], sampleRate: number, settings: Settings, onProgress: (fraction: number) => void): Promise<Float32Array[]> {
  const rate = settings.targetBpm / settings.sourceBpm;
  if (!Number.isFinite(rate) || rate < 0.5 || rate > 2 || Math.abs(settings.semitones) > 12) throw new Error('Choose a tempo between 0.5× and 2×, and pitch between −12 and +12 semitones.');
  if (rate === 1 && settings.semitones === 0) return channels;
  const moduleUrl = '/runtime/signalsmith-kernel.mjs';
  const { default: factory } = await import(/* @vite-ignore */ moduleUrl);
  const kernel: Kernel = await factory();
  kernel._presetDefault(channels.length, sampleRate);
  kernel._setTransposeSemitones(settings.semitones, 8000 / sampleRate);
  const block = 1024, inputLatency = kernel._inputLatency(), outputLatency = kernel._outputLatency();
  const capacity = Math.max(4096, inputLatency + outputLatency, block * 2);
  const pointer = kernel._setBuffers(channels.length, capacity) / 4;
  const total = Math.round(channels[0].length / rate);
  const result = channels.map(() => new Float32Array(total));
  // Seek with the leading input latency, then discard the output latency. This
  // follows the library's fixed-length processing guidance and preserves time 0.
  for (let c = 0; c < channels.length; c++) {
    const input = new Float32Array(kernel.HEAP8.buffer).subarray(pointer + c * capacity, pointer + (c + 1) * capacity);
    input.fill(0); input.set(channels[c].subarray(0, Math.min(inputLatency, channels[c].length)));
  }
  kernel._seek(inputLatency, rate);
  let inputPosition = inputLatency, outputPosition = -outputLatency;
  let produced = 0;
  const generated = total + outputLatency;
  while (produced < generated) {
    const outputCount = Math.min(block, generated - produced);
    const nextInput = inputLatency + Math.round((produced + outputCount) * rate);
    const inputCount = nextInput - inputPosition;
    for (let c = 0; c < channels.length; c++) {
      const input = new Float32Array(kernel.HEAP8.buffer).subarray(pointer + c * capacity, pointer + (c + 1) * capacity);
      input.fill(0, 0, inputCount);
      if (inputPosition < channels[c].length) input.set(channels[c].subarray(inputPosition, Math.min(inputPosition + inputCount, channels[c].length)));
    }
    kernel._process(inputCount, outputCount);
    const trim = Math.max(0, -outputPosition), destination = Math.max(0, outputPosition);
    const count = Math.min(outputCount - trim, total - destination);
    if (count > 0) for (let c = 0; c < channels.length; c++) {
      const start = pointer + (c + channels.length) * capacity + trim;
      result[c].set(new Float32Array(kernel.HEAP8.buffer).subarray(start, start + count), destination);
    }
    inputPosition = nextInput; produced += outputCount; outputPosition += outputCount;
    if (produced % (block * 32) === 0) { onProgress(produced / generated); await new Promise(resolve => setTimeout(resolve, 0)); }
  }
  kernel._reset(); onProgress(1);
  return result;
}
