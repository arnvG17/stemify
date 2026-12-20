import { describe, expect, it } from 'vitest';
import { segmentStarts, transitionWindow, makePeaks } from '../src/inference/segments';
import { wavHeader, interleave, safeName } from '../src/export/wav';
import { MODELS, modelUrl } from '../src/models/registry';
describe('segmentation and reconstruction', () => {
  it.each([1, 8, 9, 25, 31])('preserves every sample, including boundaries, for length %i', length => {
    const starts = segmentStarts(length, 8, 0.5), window = transitionWindow(8, 0.5);
    const original = Float32Array.from({ length }, (_, i) => i + 0.25), output = new Float32Array(length), weights = new Float32Array(length);
    for (const start of starts) for (let i = 0; i < Math.min(8, length - start); i++) { output[start + i] += original[start + i] * window[i]; weights[start + i] += window[i]; }
    for (let i = 0; i < length; i++) expect(output[i] / weights[i]).toBeCloseTo(original[i], 4);
  });
  it('does not run a redundant final segment', () => { expect(segmentStarts(8, 8, 0.25)).toEqual([0]); expect(segmentStarts(14, 8, 0.25)).toEqual([0, 6]); });
  it('rejects invalid overlap', () => expect(() => segmentStarts(20, 8, 1)).toThrow());
  it('includes both stereo channels in peaks', () => { expect(makePeaks([new Float32Array([0, 0]), new Float32Array([1, 0])], 2)[0]).toBe(1); });
});
describe('Float32 WAV', () => {
  it('writes a standards-based float header with a fact chunk', () => {
    const bytes = wavHeader(10, 2, 44100), view = new DataView(bytes.buffer);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(130); expect(view.getUint16(20, true)).toBe(3);
    expect(view.getUint32(46, true)).toBe(10); expect(view.getUint32(54, true)).toBe(80);
  });
  it('preserves headroom and channel ordering', () => {
    const bytes = interleave([new Float32Array([1.25, 0.5]), new Float32Array([-1.5, 0])], 0, 2), view = new DataView(bytes.buffer);
    expect(Array.from({ length: 4 }, (_, i) => view.getFloat32(i * 4, true))).toEqual([1.25, -1.5, 0.5, 0]);
  });
  it('prevents invalid RIFF sizes', () => expect(() => wavHeader(2 ** 30, 2, 44100)).toThrow());
  it('sanitizes output paths', () => expect(safeName('../a:b.wav')).toBe('.._a_b'));
});
describe('model registry', () => {
  it('uses immutable revisions with integrity hashes and exact sizes', () => {
    for (const model of Object.values(MODELS)) { expect(model.revision).toMatch(/^[a-f0-9]{40}$/); expect(model.sha256).toMatch(/^[a-f0-9]{64}$/); expect(model.bytes).toBe(model.vocalOnly ? 66759214 : 180534758); expect(modelUrl(model)).not.toContain('/main/'); }
  });
});
