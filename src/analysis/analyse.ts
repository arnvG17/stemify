import type { Analysis } from '../core/types';
type Vector = { delete(): void };
interface EssentiaInstance {
  arrayToVector(input: Float32Array): Vector;
  RhythmExtractor2013(input: Vector): { bpm: number; ticks: Vector; estimates: Vector; bpmIntervals: Vector };
  KeyExtractor(input: Vector): { key: string; scale: string; strength: number };
  shutdown(): void; delete(): void;
}
let engine: EssentiaInstance | undefined;
export async function analyse(channels: Float32Array[], sampleRate: number): Promise<Analysis> {
  if (sampleRate !== 44100) throw new Error('Analysis requires audio decoded at 44.1 kHz.');
  if (!engine) {
    const wasmUrl = '/runtime/essentia-wasm.es.js', coreUrl = '/runtime/essentia.js-core.es.js';
    const wasm = await import(/* @vite-ignore */ wasmUrl), core = await import(/* @vite-ignore */ coreUrl);
    const factory = wasm.EssentiaWASM ?? wasm.default;
    const module = typeof factory === 'function' ? await factory({ locateFile: (file: string) => `/runtime/${file}` }) : await factory;
    engine = new core.default(module) as EssentiaInstance;
  }
  // A representative 90-second excerpt bounds analysis work. A manual correction
  // remains authoritative for live tempo, modulation, or ambiguous musical keys.
  const length = Math.min(channels[0].length, 90 * sampleRate), offset = Math.max(0, Math.floor((channels[0].length - length) / 2));
  const mono = new Float32Array(length);
  let energy = 0;
  for (let i = 0; i < length; i++) { for (const c of channels) mono[i] += c[offset + i] / channels.length; energy += mono[i] ** 2; }
  if (energy / length < 1e-10 || length < sampleRate * 3) return { bpm: null, key: null, scale: null, strength: null };
  const vector = engine.arrayToVector(mono);
  const allocated: Vector[] = [vector];
  try {
    const rhythm = engine.RhythmExtractor2013(vector);
    allocated.push(rhythm.ticks, rhythm.estimates, rhythm.bpmIntervals);
    const key = engine.KeyExtractor(vector);
    return { bpm: Number.isFinite(rhythm.bpm) && rhythm.bpm > 0 ? rhythm.bpm : null, key: key.strength >= 0.35 ? key.key : null, scale: key.strength >= 0.35 ? key.scale : null, strength: key.strength };
  } finally { for (const value of allocated) value?.delete(); }
}
