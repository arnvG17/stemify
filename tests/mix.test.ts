import { expect, it } from 'vitest';
import { effectiveGains, initialMix, mixBlock } from '../src/export/mix';

it('sums aligned stereo samples using the exact mixer gain settings and preserves headroom', () => {
  const tracks = [[new Float32Array([1, -1]), new Float32Array([0.5, -0.5])], [new Float32Array([0.5, 1]), new Float32Array([-0.5, 1])]];
  const mixed = mixBlock(tracks, [1.5, 0.5]);
  expect([...mixed[0]]).toEqual([1.75, -1]); expect([...mixed[1]]).toEqual([0.5, -0.25]);
  expect([...tracks[0][0]]).toEqual([1, -1]);
});
it('uses the same gain decisions for muted and soloed tracks, including silence', () => {
  expect(effectiveGains({ volumes: [0.5, 1.5, 1, 1], muted: [1], solo: null })).toEqual([0.5, 0, 1, 1]);
  expect(effectiveGains({ volumes: [0.5, 1.5, 1, 1], muted: [1], solo: 2 })).toEqual([0, 0, 1, 0]);
  expect(effectiveGains({ volumes: [1, 1], muted: [0, 1], solo: null })).toEqual([0, 0]);
});
it('opens the splitter with the full mix and the remover with instrumental only', () => {
  const tracks = ['Vocals', 'Instrumental'].map(name => ({ name, channels: [], peaks: new Float32Array() }));
  expect(initialMix(tracks, 'stems')).toEqual({ volumes: [1, 1], muted: [], solo: null });
  expect(initialMix(tracks, 'vocals')).toEqual({ volumes: [1, 1], muted: [0], solo: null });
});
