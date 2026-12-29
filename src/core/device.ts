import { MAX_DURATION, MAX_FILE_BYTES, MAX_RESULT_BYTES, type Backend, type CompactVocalModel, type Tool, type VocalModel } from './types';

export interface DeviceCapabilities {
  mobile: boolean; memoryGiB?: number; cores: number; gpu: boolean;
  maxBufferSize?: number; maxStorageBufferBindingSize?: number;
}
export interface DevicePlan {
  tier: 'standard' | 'careful' | 'limited'; backend: 'webgpu' | 'wasm';
  label: string; reason: string; lowMemory: boolean; allowed: boolean;
  maxDuration: number; maxFileBytes: number; maxResultBytes: number;
  capabilities: DeviceCapabilities; recovering: boolean; compactVocalModel?: CompactVocalModel;
}
const MiB = 1024 ** 2;
const MARKER = 'stemify-processing-incomplete-v1';
const vocalReason: Record<CompactVocalModel, string> = {
  spleeter: 'Separate vocals and backing at 44.1 kHz on this phone.',
  blend: 'Open-Unmix and Spleeter run in two passes to reduce leakage in both tracks.',
  'open-unmix': 'Open-Unmix uses 22.05 kHz audio to reduce memory use.',
  'open-unmix-clean': 'Open-Unmix favours confident estimates to reduce spill in both tracks.',
  'open-unmix-strong': 'Open-Unmix applies more vocal reduction with the same memory settings. Some instruments may be quieter.',
  mdx23c: 'MDX23C uses a different separation model and usually takes longer. Audio is processed at 22.05 kHz.',
};

export function interruptedRun(): boolean {
  try {
    const started = Number(sessionStorage.getItem(MARKER));
    return started > 0 && Date.now() - started < 86400_000;
  } catch { return false; }
}
export function markRun(active: boolean) {
  try { if (active) sessionStorage.setItem(MARKER, String(Date.now())); else sessionStorage.removeItem(MARKER); } catch { /* Storage is optional. */ }
}

function compactVocalModel(tool: Tool, mobile: boolean, model: VocalModel): CompactVocalModel | undefined {
  if (!mobile || tool !== 'vocals') return;
  if (model !== 'auto') return model;
  return 'open-unmix-clean';
}

/** Device signals choose the engine and memory-retention settings, not clip length. */
export function planDevice(capabilities: DeviceCapabilities, requested: Backend = 'auto', recovering = false, tool: Tool = 'stems', model: VocalModel = 'auto'): DevicePlan {
  const { mobile, memoryGiB, cores, gpu, maxBufferSize, maxStorageBufferBindingSize } = capabilities;
  const compact = mobile && tool === 'vocals' && model === 'auto' && !recovering && (memoryGiB ?? 4) > 2
    ? 'spleeter' : compactVocalModel(tool, mobile, model);
  if (compact && memoryGiB !== undefined && memoryGiB <= 1) return {
    tier: 'limited', backend: 'wasm', label: 'Separation limited', reason: 'This phone reports too little memory for vocal removal. Try a laptop.',
    lowMemory: true, allowed: false, maxDuration: 0, maxFileBytes: MAX_FILE_BYTES, maxResultBytes: MAX_RESULT_BYTES,
    capabilities, recovering, compactVocalModel: compact,
  };
  if (compact) return {
    tier: 'careful', backend: 'wasm', label: 'Mobile vocal removal',
    reason: vocalReason[compact],
    lowMemory: true, allowed: true, maxDuration: MAX_DURATION, maxFileBytes: MAX_FILE_BYTES, maxResultBytes: MAX_RESULT_BYTES,
    capabilities, recovering, compactVocalModel: compact,
  };
  const usableGpu = gpu && (maxBufferSize === undefined || maxBufferSize >= 256 * MiB) && (maxStorageBufferBindingSize === undefined || maxStorageBufferBindingSize >= 128 * MiB);
  const backend = requested === 'wasm' || !usableGpu ? 'wasm' : 'webgpu';
  const allowed = !(memoryGiB !== undefined && memoryGiB <= (tool === 'vocals' ? 1 : 2)) && !(requested === 'webgpu' && !usableGpu);
  const careful = mobile || backend === 'wasm' || memoryGiB === undefined || memoryGiB < 8 || cores < 4 || recovering;
  const tier = !allowed ? 'limited' : careful ? 'careful' : 'standard';
  const maxDuration = allowed ? MAX_DURATION : 0;
  const label = !allowed ? 'Separation limited' : recovering ? 'Recovery mode' : careful ? 'Careful mode' : 'Standard mode';
  const reason = !allowed ? (requested === 'webgpu' && !usableGpu ? 'This browser cannot provide the GPU features this model needs. Choose Automatic or CPU.' : 'This device reports too little memory for this separation model. BPM and tempo tools are still available.')
    : recovering ? 'A previous run stopped before completion. Reduced memory retention is enabled; recordings up to 10 minutes remain supported.'
    : backend === 'wasm' ? 'Using the CPU because GPU processing is unavailable or CPU was selected. This is slower and still needs substantial memory.'
    : careful ? 'Using your GPU with reduced memory retention. Recordings up to 10 minutes are supported.'
    : 'Using your GPU with the standard recording limits.';
  return { tier, backend, label, reason, lowMemory: careful, allowed, maxDuration,
    maxFileBytes: MAX_FILE_BYTES, maxResultBytes: MAX_RESULT_BYTES,
    capabilities, recovering };
}

let pending: Promise<DeviceCapabilities> | undefined;
export function inspectDevice(tool: Tool = 'stems', model: VocalModel = 'auto'): Promise<DeviceCapabilities> {
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: { requestAdapter(): Promise<{ limits: { maxBufferSize: number; maxStorageBufferBindingSize: number } } | null> } };
  const mobile = isMobileDevice();
  const capabilities = { mobile, memoryGiB: Number.isFinite(nav.deviceMemory) && nav.deviceMemory! > 0 ? nav.deviceMemory : undefined,
    cores: Math.max(1, nav.hardwareConcurrency || 1), gpu: false };
  if (compactVocalModel(tool, mobile, model)) return Promise.resolve(capabilities);
  return pending ??= (async () => {
    let adapter: { limits: { maxBufferSize: number; maxStorageBufferBindingSize: number } } | null = null;
    try {
      // A probe must not keep the interface waiting indefinitely on a bad driver.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try { adapter = await Promise.race([nav.gpu?.requestAdapter() ?? Promise.resolve(null), new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 4000); })]); }
      finally { clearTimeout(timer); }
    } catch { /* CPU remains an option when adapter discovery fails. */ }
    return { ...capabilities, gpu: !!adapter,
      maxBufferSize: adapter?.limits?.maxBufferSize, maxStorageBufferBindingSize: adapter?.limits?.maxStorageBufferBindingSize };
  })();
}

export function isMobileDevice() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 ||
    (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData?.mobile === true;
}
