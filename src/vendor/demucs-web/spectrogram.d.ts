interface TrackSpec { leftReal: Float32Array; leftImag: Float32Array; rightReal: Float32Array; rightImag: Float32Array; }
export function prepareModelInput(left: Float32Array, right: Float32Array): { waveform: Float32Array; magSpec: Float32Array; numBins: number; numFrames: number; originalLength: number };
export function standaloneMask(output: Float32Array, selectedTrack?: number): TrackSpec[];
export function standaloneIspec(spec: TrackSpec, length: number): { left: Float32Array; right: Float32Array };
