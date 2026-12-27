export function stft(signal: Float32Array, fftSize: number, hopSize: number): { real: Float32Array; imag: Float32Array; numFrames: number; numBins: number };
export function istft(real: Float32Array, imag: Float32Array, frames: number, bins: number, fftSize: number, hopSize: number, length?: number): Float32Array;
export function reflectPad(signal: Float32Array, left: number, right: number): Float32Array;
export function fft(realOut: Float32Array, imagOut: Float32Array, input: Float32Array, size: number): void;
export function ifft(realOut: Float32Array, imagOut: Float32Array, realIn: Float32Array, imagIn: Float32Array, size: number): void;
export function getHannWindow(size: number): Float32Array;
