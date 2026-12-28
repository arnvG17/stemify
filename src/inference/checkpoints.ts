import { createSHA256 } from 'hash-wasm';
import { checkpointName } from '../core/phone';
import { withDeadline } from '../core/deadline';

// Only encrypted section estimates are cached. The key stays in this tab's
// session. A different decode, model or window cannot reuse stale estimates.
export async function checkpoints(secret: string | undefined, channels: Float32Array[]) {
  if (!secret || !globalThis.caches || !crypto.subtle) return;
  const name = checkpointName(secret);
  const cache = await caches.open(name);
  const material = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const hash = await createSHA256();
  hash.init();
  for (const channel of channels) hash.update(new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength));
  const base = location.origin + '/__sections/' + hash.digest() + '/';
  return async (id: string, count: number, predict: () => Promise<Float32Array[]>) => {
    const url = base + id, additionalData = new TextEncoder().encode(url);
    try {
      const hit = await withDeadline(cache.match(url), 1500, 'Cache unavailable');
      if (hit) {
        const data = new Uint8Array(await hit.arrayBuffer());
        const values = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData }, key, data.subarray(12));
        if (values.byteLength === count * channels.length * 4)
          return { output: channels.map((_, c) => new Float32Array(values, c * count * 4, count)), restored: true };
      }
    } catch { /* Recompute missing, evicted or damaged sections. */ }
    const output = await predict();
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12)), samples = new Float32Array(count * channels.length);
      output.forEach((a, i) => samples.set(a, count * i));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, samples);
      await withDeadline(cache.put(url, new Response(new Blob([iv, data]))), 1500, 'Cache unavailable');
    } catch { /* Separation continues without recovery if storage is full. */ }
    return { output, restored: false };
  };
}
