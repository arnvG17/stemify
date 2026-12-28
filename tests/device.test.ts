import { afterEach, expect, it, vi } from 'vitest';
import { interruptedRun, markRun, planDevice, type DeviceCapabilities } from '../src/core/device';
import { standaloneMask } from '../src/vendor/demucs-web/spectrogram.js';

const desktop: DeviceCapabilities = { mobile: false, memoryGiB: 8, cores: 8, gpu: true, maxBufferSize: 1024 ** 3, maxStorageBufferBindingSize: 1024 ** 3 };
afterEach(() => vi.unstubAllGlobals());
it('keeps the original desktop GPU limits on a capable device', () => {
  expect(planDevice(desktop)).toMatchObject({ tier: 'standard', backend: 'webgpu', maxDuration: 600, lowMemory: false, allowed: true });
});
it.each([
  { ...desktop, mobile: true }, { ...desktop, memoryGiB: undefined }, { ...desktop, memoryGiB: 4 }, { ...desktop, cores: 2 },
])('retains the full recording length while reducing memory retention: %j', capabilities => {
  expect(planDevice(capabilities)).toMatchObject({ tier: 'careful', maxDuration: 600, maxResultBytes: 1024 ** 3, lowMemory: true });
});
it.each([
  { ...desktop, gpu: false }, { ...desktop, maxBufferSize: 128 * 1024 ** 2 }, { ...desktop, maxStorageBufferBindingSize: 64 * 1024 ** 2 },
])('selects CPU processing without shortening the supported recording: %j', capabilities => {
  expect(planDevice(capabilities)).toMatchObject({ backend: 'wasm', maxDuration: 600, lowMemory: true, allowed: true });
});
it('does not confuse CPU availability with enough memory for the model', () => {
  expect(planDevice({ ...desktop, memoryGiB: 2 })).toMatchObject({ allowed: false, tier: 'limited', maxDuration: 0 });
});
it('honors explicit backend selection and refuses unavailable explicit GPU', () => {
  expect(planDevice(desktop, 'wasm')).toMatchObject({ backend: 'wasm', maxDuration: 600 });
  expect(planDevice({ ...desktop, gpu: false }, 'webgpu').allowed).toBe(false);
});
it('recognizes an incomplete run across a reload, without persisting audio', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  expect(interruptedRun()).toBe(false); markRun(true); expect(interruptedRun()).toBe(true);
  expect(planDevice(desktop, 'auto', interruptedRun())).toMatchObject({ recovering: true, maxDuration: 600, lowMemory: true });
  markRun(false); expect(interruptedRun()).toBe(false);
});
it('reconstructs one stem from the original tensor without copying four spectra', () => {
  const size = 2048 * 336, data = new Float32Array(16 * size);
  for (let channel = 0; channel < 16; channel++) data.fill(channel + 0.25, channel * size, (channel + 1) * size);
  const [spec] = standaloneMask(data, 3);
  expect(spec.leftReal.buffer).toBe(data.buffer); expect(spec.rightImag.buffer).toBe(data.buffer);
  expect([spec.leftReal[0], spec.leftImag[22], spec.rightReal[61], spec.rightImag[size - 1]]).toEqual([12.25, 13.25, 14.25, 15.25]);
  expect(standaloneMask(data)).toHaveLength(4);
});

it('keeps compact vocal separation available on a two-GiB phone without enabling the larger four-stem model', () => {
  const phone = { ...desktop, mobile: true, memoryGiB: 2, gpu: false };
  expect(planDevice(phone, 'auto', false, 'vocals')).toMatchObject({ allowed: true, maxDuration: 600, backend: 'wasm', lowMemory: true, compactVocalModel: 'open-unmix-clean' });
  expect(planDevice(phone, 'auto', false, 'stems').allowed).toBe(false);
});

it('keeps the desktop route and never selects the full model on an Android GPU', () => {
  expect(planDevice(desktop, 'auto', false, 'vocals').compactVocalModel).toBeUndefined();
  const phone = { ...desktop, mobile: true };
  expect(planDevice({ ...phone, memoryGiB: 1 }, 'auto', false, 'vocals').allowed).toBe(false);
  expect(planDevice(phone, 'webgpu', false, 'vocals')).toMatchObject({ backend: 'wasm', compactVocalModel: 'open-unmix-clean' });
  expect(planDevice(phone, 'auto', false, 'vocals', 'open-unmix-clean').compactVocalModel).toBe('open-unmix-clean');
  expect(planDevice(phone, 'auto', false, 'stems').compactVocalModel).toBeUndefined();
});
