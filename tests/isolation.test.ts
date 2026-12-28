import { expect, it } from 'vitest';
import { reduceSpill } from '../src/inference/isolation';

it('keeps the dominant source and reduces spill in both tracks without jumps at block edges', () => {
  const n = 65536 * 2 + 113;
  const input = Float32Array.from({ length: n }, (_, i) => .5 * Math.cos(2 * Math.PI * i / 32));
  for (const flip of [true, false]) {
    const lead = input.slice(), spill = Float32Array.from(input, v => .1 * v);
    const progress: number[] = [];
    const left = flip ? lead : spill, right = flip ? spill : lead;
    reduceSpill([left], [right], f => progress.push(f));
    expect(progress).toHaveLength(3);
    expect(progress.at(-1)).toBe(1);
    let error = 0, peak = 0;
    for (let i = 0; i < n; i++) {
      error = Math.max(error, Math.abs(lead[i] - input[i]));
      peak = Math.max(peak, Math.abs(spill[i]));
    }
    expect(error).toBeLessThan(.001);
    expect(peak).toBeLessThan(.014);
  }
});

it('handles tiny inputs and stereo silence', () => {
  for (const n of [1, 97, 65536]) {
    const a = new Float32Array(n), b = a.slice();
    reduceSpill([a, b], [a.slice(), b.slice()], () => {});
    expect(a.every(v => v === 0)).toBe(true);
    expect(b.every(v => v === 0)).toBe(true);
  }
});
