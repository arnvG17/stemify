import { expect, it } from 'vitest';
import { normalization } from '../src/inference/normalization';

it('retains the reference mono mean and sample standard deviation', () => {
  expect(normalization([new Float32Array([0, 1, 2]), new Float32Array([0, 1, 2])])).toEqual({ mean: 1, std: 1 });
});
it('preserves opposing stereo channels without extreme amplification', () => {
  const left = new Float32Array([1, -1, 0.5, -0.5]), right = left.map(value => -value);
  const { mean, std } = normalization([left, right]);
  expect(mean).toBe(0);
  expect(std).toBeCloseTo(Math.sqrt(0.625), 12);
  for (const channel of [left, right]) for (const value of channel) expect((value - mean) / std * std + mean).toBeCloseTo(value, 12);
});
it('keeps silence finite and rejects non-finite input before model loading', () => {
  expect(normalization([new Float32Array(4), new Float32Array(4)])).toEqual({ mean: 0, std: 1e-8 });
  expect(() => normalization([new Float32Array([NaN]), new Float32Array([0])])).toThrow('invalid audio samples');
  expect(() => normalization([new Float32Array([0]), new Float32Array([Infinity])])).toThrow('invalid audio samples');
});
