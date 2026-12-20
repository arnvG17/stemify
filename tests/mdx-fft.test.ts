import { expect, it } from 'vitest';
import { mixedRadixFft } from '../src/dsp/mixed-radix-fft';

it.each([3 * 8, 5 * 8, 15 * 8])('matches DFT phase and reconstructs the samples for length %i', size => {
  const signal = Float32Array.from({ length: size }, (_, i) => 0.3 * Math.cos(i * 0.7) + 0.4 * Math.sin(i * 1.1));
  const transform = mixedRadixFft(size);
  transform.forward(signal);
  for (let k = 0; k <= size / 2; k++) {
    const real = signal.reduce((sum, value, i) => sum + value * Math.cos(2 * Math.PI * k * i / size), 0);
    const imag = signal.reduce((sum, value, i) => sum - value * Math.sin(2 * Math.PI * k * i / size), 0);
    expect(transform.real[k]).toBeCloseTo(real, 5);
    expect(transform.imag[k]).toBeCloseTo(imag, 5);
  }
  const output = new Float32Array(size);
  transform.inverse(output);
  for (let i = 0; i < size; i++) expect(output[i]).toBeCloseTo(signal[i], 6);
});

it('reconstructs a full 7680-point stereo-model window without phase or scale drift', () => {
  const size = 7680, transform = mixedRadixFft(size);
  const input = Float32Array.from({ length: size }, (_, i) => .12 * Math.sin(2 * Math.PI * 13 * i / size) + .2 * Math.cos(2 * Math.PI * 387 * i / size) + .03);
  transform.forward(input);
  expect(transform.real[0]).toBeCloseTo(.03 * size, 3);
  expect(transform.imag[13]).toBeCloseTo(-.06 * size, 3);
  expect(transform.real[387]).toBeCloseTo(.1 * size, 3);
  const output = new Float32Array(size); transform.inverse(output);
  let error = 0; for (let i = 0; i < size; i++) error = Math.max(error, Math.abs(input[i] - output[i]));
  expect(error).toBeLessThan(2e-6);
});
