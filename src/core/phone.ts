import type { SongInfo } from './decode';
import type { DeviceCapabilities } from './device';
import type { CompactVocalModel, VocalModel } from './types';

export const timeTarget = (duration: number) => Math.max(300, duration);
const key = (model: CompactVocalModel) => 'stemify-speed-v2-' + model;
export function speed(model: CompactVocalModel) {
  try {
    const value = JSON.parse(localStorage.getItem(key(model)) || 'null');
    if (value?.at > Date.now() - 7 * 86400_000 && Number.isFinite(value.rate) && value.rate > 0) return value.rate as number;
  } catch { /* A fresh measurement works without storage. */ }
}
export function rememberSpeed(model: CompactVocalModel, rate: number) {
  try { localStorage.setItem(key(model), JSON.stringify({ at: Date.now(), rate })); } catch { /* Optional. */ }
}

// Conservative peak estimates in MiB, not measurements of available RAM.
// Decode, inference and mixer are distinct phases. Include browser overhead,
// compressed input, native decoder scratch and both PCM playback copies.
export function phoneChoice(device: DeviceCapabilities, info: SongInfo, selection: VocalModel, interrupted: boolean) {
  const { duration, count, bytes, sourceRate } = info;
  const ram = device.memoryGiB ?? 2;
  const budget = ram <= 1 ? 0 : ram <= 2 ? 410 : ram < 6 ? 550 : 720;
  const file = bytes / 1048576, audio = duration * 22050 * count * 4 / 1048576;
  const peak = (heap: number) => 64 + Math.max(
    file * 2 + audio * (1 + sourceRate / 22050), file + audio * 2 + heap, file + audio * 4);
  const automatic = selection === 'auto';
  const blendFits = ram >= 4 && device.cores >= 4 && !interrupted && peak(390) <= budget;
  const target = timeTarget(duration);
  // Spleeter uses two full-rate PCM buffers plus two ONNX sessions.
  const peakHQ = 64 + Math.max(file * 2 + audio * (2 + sourceRate / 22050), file + audio * 4 + 400, file + audio * 8);
  const hqFits = (device.memoryGiB ?? 4) > 2 && peakHQ <= (device.memoryGiB ? budget : 550);
  const hqRate = speed('spleeter');
  const useHQ = hqFits && !interrupted && (!hqRate || hqRate * duration + 8 <= target);
  const model: CompactVocalModel = automatic ? useHQ ? 'spleeter' : 'open-unmix-clean' : selection;
  const allowed = model === 'spleeter' ? hqFits : model === 'blend' ? blendFits : peak(model === 'mdx23c' ? 320 : 205) <= budget;
  const rate = speed(model);
  const estimate = rate === undefined ? undefined : Math.ceil(8 + rate * duration);
  const reason = !allowed ? 'This song may use more memory than this phone can spare.'
    : interrupted ? 'A previous run on this phone stopped early.'
    : estimate && estimate > target ? 'This phone is likely to take longer than the target for this song.' : '';
  return { model, allowed, estimate, reason, target };
}

const sessionKey = 'stemify-section-key-v1';
export function checkpointKey() {
  try {
    const previous = sessionStorage.getItem(sessionKey);
    if (previous && Number(previous.split('-')[0]) > Date.now() - 86400_000) return previous;
    const secret = Date.now() + '-' + crypto.randomUUID();
    sessionStorage.setItem(sessionKey, secret);
    return secret;
  } catch { return undefined; }
}
export function dropCheckpoint() {
  try {
    const secret = sessionStorage.getItem(sessionKey);
    sessionStorage.removeItem(sessionKey);
    if (secret) void caches.delete(checkpointName(secret)).catch(() => {});
  } catch { /* Optional. */ }
}
export const checkpointName = (secret: string) => 'stemify-resume-' + secret.split('-').slice(0, 2).join('-');
export async function clearOldSections() {
  try {
    for (const name of await caches.keys()) {
      const match = /^stemify-resume-(\d+)-/.exec(name);
      if (match && Number(match[1]) < Date.now() - 86400_000) await caches.delete(name);
    }
  } catch { /* Best-effort eviction on the next visit. */ }
}
