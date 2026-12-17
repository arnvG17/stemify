export const BINARY_BYTES = 28_747_738;
const BINARY_SHA256 = 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec';
let pending: Promise<Uint8Array> | undefined;

export function loadRuntimeBinary(): Promise<Uint8Array> {
  if (!pending) pending = (async () => {
    const parts = await Promise.all([0, 1].map(async index => {
      const response = await fetch(`/runtime/ort-wasm-simd-threaded.asyncify.${index}.wasm`);
      if (!response.ok) throw new Error('The GPU runtime could not be downloaded. Please try again.');
      return new Uint8Array(await response.arrayBuffer());
    }));
    if (parts.reduce((total, part) => total + part.length, 0) !== BINARY_BYTES) throw new Error('The GPU runtime download is incomplete. Please refresh and try again.');
    const binary = new Uint8Array(BINARY_BYTES);
    binary.set(parts[0]); binary.set(parts[1], parts[0].length);
    const digest = await crypto.subtle.digest('SHA-256', binary);
    const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    if (hash !== BINARY_SHA256) throw new Error('GPU runtime verification failed. Please refresh and try again.');
    return binary;
  })().catch(error => { pending = undefined; throw error; });
  return pending;
}
