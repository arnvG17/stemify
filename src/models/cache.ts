import { createSHA256 } from 'hash-wasm';
import { SPLEETER_MODELS, MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL, MODELS, modelUrl, type ModelAsset } from './registry';
import type { Progress } from '../core/types';
import { withDeadline } from '../core/deadline';
const CACHE_NAME = 'audio-lab-models-v1';
const DIRECTORY = 'audio-lab-models';
async function directory(): Promise<FileSystemDirectoryHandle | null> {
  try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(DIRECTORY, { create: true }); } catch { return null; }
}
export async function verified(bytes: Uint8Array, model: ModelAsset): Promise<boolean> {
  if (bytes.byteLength !== model.bytes) return false;
  const hash = await createSHA256(); hash.init(); hash.update(bytes);
  return hash.digest() === model.sha256;
}
export async function loadModel(model: ModelAsset, progress: (p: Progress) => void, mobile = false): Promise<Uint8Array> {
  const storage = <T>(operation: Promise<T>) => mobile ? withDeadline(operation, 5_000, 'Model storage did not respond.') : operation;
  const run = async () => {
    if (mobile) progress({ stage: 'loading', progress: 0, detail: 'Looking for the saved model…' });
    const dir = await storage(directory()).catch(() => null);
    if (dir) {
      try {
        const file = await storage(dir.getFileHandle(model.sha256).then(handle => handle.getFile()));
        const bytes = new Uint8Array(await file.arrayBuffer());
        progress({ stage: 'verifying', progress: 0, detail: 'Checking cached model integrity…' });
        if (await verified(bytes, model)) return bytes;
        await storage(dir.removeEntry(model.sha256));
      } catch { /* A cache miss or an evicted model is recoverable. */ }
    }
    // OPFS can exist while individual reads/writes fail. In that case a prior
    // download may have been stored successfully in the Cache API fallback.
    if ('caches' in globalThis) {
      try {
        const cached = await storage(caches.open(CACHE_NAME).then(cache => cache.match(modelUrl(model))));
        if (cached) { const bytes = new Uint8Array(await cached.arrayBuffer()); if (await verified(bytes, model)) return bytes; }
      } catch { /* Continue without persistent storage. */ }
    }
    progress({ stage: 'downloading', progress: 0, detail: `Downloading ${model.name} · ${(model.bytes / 1048576).toFixed(0)} MiB` });
    let url = modelUrl(model);
    if (import.meta.env.DEV) {
      const local = `/__models/${model.sha256}`;
      try { if ((await fetch(local, { method: 'HEAD' })).ok) url = local; } catch { /* Public pinned source remains available. */ }
    }
    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok || !response.body) throw new Error(`Model download unavailable (${response.status}). Your audio has stayed on this device. Try again later.`);
    const hash = await createSHA256(); hash.init();
    const bytes = new Uint8Array(model.bytes);
    const reader = response.body.getReader();
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        if (offset + value.length > bytes.length) throw new Error('The model exceeds its pinned size. Download rejected.');
        bytes.set(value, offset); hash.update(value); offset += value.length;
        progress({ stage: 'downloading', progress: offset / model.bytes, detail: `Model download · ${(offset / 1048576).toFixed(1)} / ${(model.bytes / 1048576).toFixed(1)} MiB` });
      }
    } finally { await reader.cancel().catch(() => undefined); }
    progress({ stage: 'verifying', progress: 1, detail: 'Verifying model SHA-256…' });
    if (offset !== model.bytes || hash.digest() !== model.sha256) throw new Error('Model integrity check failed. The downloaded file will not be used.');
    let stored = false;
    if (dir) {
      const save = async () => {
        const writer = await (await dir.getFileHandle(model.sha256, { create: true })).createWritable();
        try { await writer.write(bytes as Uint8Array<ArrayBuffer>); await writer.close(); }
        catch (error) { await writer.abort().catch(() => undefined); throw error; }
      };
      try {
        await storage(save());
        stored = true;
      } catch {
        // A timed-out save can still be in flight. Avoid starting a second write
        // with the same large buffer while mobile inference gets underway.
        if (mobile) return bytes;
      }
    }
    if (!stored && 'caches' in globalThis) {
      try { await storage(caches.open(CACHE_NAME).then(cache => cache.put(modelUrl(model), new Response(bytes as Uint8Array<ArrayBuffer>)))); }
      catch { progress({ stage: 'verifying', progress: 1, detail: 'Model verified. Storage unavailable; this visit will use memory only.' }); }
    }
    return bytes;
  };
  // The studio already serializes separation jobs across tabs. Allow mobile
  // workers to continue even if a suspended tab holds the model-specific lock.
  return !mobile && navigator.locks ? navigator.locks.request(`audio-lab-download-${model.sha256}`, run) : run();
}
export async function cachedModelIds(): Promise<string[]> {
  const dir = await directory(), found: string[] = [];
  for (const model of [...Object.values(MODELS), MOBILE_VOCALS_MODEL, MDX_VOCALS_MODEL, ...SPLEETER_MODELS]) {
    try {
      if (dir && (await (await dir.getFileHandle(model.sha256)).getFile()).size === model.bytes) { found.push(model.id); continue; }
    } catch { /* An OPFS miss does not establish that the fallback cache missed. */ }
    try {
      if ('caches' in globalThis && await (await caches.open(CACHE_NAME)).match(modelUrl(model))) found.push(model.id);
    } catch { /* Neither store has an accessible entry. */ }
  }
  return found;
}
export async function clearModelCache(): Promise<void> {
  try { await (await navigator.storage.getDirectory()).removeEntry(DIRECTORY, { recursive: true }); } catch { /* Already clear. */ }
  if ('caches' in globalThis) await caches.delete(CACHE_NAME);
}
