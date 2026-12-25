import { expect, it } from 'vitest';
import * as ort from 'onnxruntime-web/wasm';
import { makeBleedFilter, vocalEstimator, prepareVocalWindow } from '../src/inference/studio-vocals';

it('preserves stereo amplitude and timing through model spectrogram preparation and reconstruction', async () => {
  const fft = 7680, count = 122368, start = fft, length = count + 3 * fft;
  const channels = [13, 387].map((bin, channel) => Float32Array.from({ length }, (_, i) =>
    .2 * Math.sin(2 * Math.PI * bin * i / fft + channel * .7)));
  const identity = { run: async (feeds: Record<string, ort.Tensor>) => {
    expect(feeds.input.dims).toEqual([1, 4, 3072, 128]);
    return { output: new ort.Tensor('float32', (feeds.input.data as Float32Array).map(x => x / 1.009), [1, 4, 3072, 128]) };
  } };
  const reconstructed = await vocalEstimator(identity, ort)(channels, start, count);
  for (let channel = 0; channel < 2; channel++) {
    let error = 0;
    for (let i = 0; i < count; i++) error = Math.max(error, Math.abs(reconstructed[channel][i] - channels[channel][start + i]));
    expect(error).toBeLessThan(3e-6);
  }
});

it('rejects an unexpected model before attempting the declared-window adjustment', () => {
  expect(() => prepareVocalWindow(new Uint8Array(32))).toThrow('unexpected shape');
});

it('reduces instrument spill in vocal bins and voice spill in the backing track without changing stereo balance', () => {
  const clean = makeBleedFilter(1, 1);
  const mix = new Float32Array([1, .5, -.3, -.6]);
  for (const fraction of [.04, .5, .96]) {
    const values = mix.map(x => x * fraction / 1.009);
    clean(mix, values);
    const gain = values[0] * 1.009;
    if (fraction === .04) expect(gain).toBeLessThan(.03);
    if (fraction === .96) expect(gain).toBeGreaterThan(.965);
    if (fraction === .5) expect(gain).toBeCloseTo(.5, 3);
    for (const [index, value] of values.entries()) expect(value * 1.009).toBeCloseTo(mix[index] * gain, 6);
  }
});
