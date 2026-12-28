import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cachedModelIds, loadModel } from '../src/models/cache';
import { SPLEETER_MODELS, MODELS, MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL } from '../src/models/registry';

const bytes = new Uint8Array([1, 2, 3]);
const model = { ...MODELS.stems, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
const getFileHandle = vi.fn(), removeEntry = vi.fn(), match = vi.fn(), open = vi.fn(), fetchModel = vi.fn();
beforeEach(() => {
  getFileHandle.mockReset().mockRejectedValue(new DOMException('Missing', 'NotFoundError'));
  removeEntry.mockReset().mockResolvedValue(undefined);
  match.mockReset().mockImplementation(async () => new Response(bytes.slice()));
  open.mockReset().mockResolvedValue({ match });
  fetchModel.mockReset().mockRejectedValue(new Error('Unexpected network request'));
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => ({ getFileHandle, removeEntry }) }) } });
  vi.stubGlobal('caches', { open });
  vi.stubGlobal('fetch', fetchModel);
});
afterEach(() => vi.unstubAllGlobals());

it('uses a verified Cache API model when OPFS exists but its entry is missing', async () => {
  expect(await loadModel(model, () => {})).toEqual(bytes);
  expect(fetchModel).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledWith('audio-lab-models-v1');
});

it('reports fallback model entries even when OPFS lookup throws', async () => {
  expect((await cachedModelIds()).sort()).toEqual([...Object.values(MODELS), MOBILE_VOCALS_MODEL, MDX_VOCALS_MODEL, ...SPLEETER_MODELS].map(item => item.id).sort());
  expect(fetchModel).not.toHaveBeenCalled();
});

it('prefers a verified OPFS entry without querying the fallback or network', async () => {
  getFileHandle.mockResolvedValue({ getFile: async () => ({ arrayBuffer: async () => bytes.slice().buffer }) });
  expect(await loadModel(model, () => {})).toEqual(bytes);
  expect(open).not.toHaveBeenCalled();
  expect(fetchModel).not.toHaveBeenCalled();
});

it('uses the fallback cache on a phone when model storage and the model lock are stuck', async () => {
  vi.useFakeTimers();
  try {
    const request = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('navigator', { storage: { getDirectory: () => new Promise(() => {}) }, locks: { request } });
    const loading = loadModel(model, () => {}, true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await loading).toEqual(bytes);
    expect(request).not.toHaveBeenCalled();
    expect(fetchModel).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
