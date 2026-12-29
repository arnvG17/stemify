export type Tool = 'tempo' | 'stems' | 'vocals';
export const DEFAULT_STUDIO_TOOL = 'vocals' satisfies Tool;
export type ExportFormat = 'wav' | 'mp3';
export interface MixState { volumes: number[]; muted: number[]; solo: number | null; }
export type Operation = 'analysing' | 'separating' | 'preview' | 'rendering' | 'encoding';
export type Backend = 'auto' | 'wasm' | 'webgpu';
export type CompactVocalModel = 'spleeter' | 'blend' | 'open-unmix' | 'open-unmix-clean' | 'open-unmix-strong' | 'mdx23c';
export type VocalModel = 'auto' | CompactVocalModel;
export type Stage = 'checking' | 'uploading' | 'decoding' | 'analysing' | 'downloading' | 'verifying' | 'loading' | 'initializing' | 'processing' | 'reconstructing' | 'encoding' | 'completed' | 'failed' | 'cancelled';
export interface Settings { sourceBpm: number; targetBpm: number; semitones: number; backend: Backend; overlap: number; bpmDetected?: boolean; lowMemory?: boolean; }
export interface Analysis { bpm: number | null; key: string | null; scale: string | null; strength: number | null; }
export interface Track { name: string; channels: Float32Array[]; peaks: Float32Array; }
export interface Metrics { stronger?: boolean; backingSha256?: string; elapsedMs: number; inferenceMs: number; loadMs: number; engine: string; segments: number; restoredSegments?: number; extraIsolation?: boolean; profile?: string; modelSha256?: string; overlap?: number; }
export interface AudioResult { id: string; name: string; sampleRate: number; tracks: Track[]; duration: number; metrics: Metrics; }
export interface Progress { stage: Stage; progress: number; detail: string; etaSeconds?: number; engine?: string; secondsPerSecond?: number; }
export type WorkerCommand =
  | { type: 'run'; id: string; tool: Tool; channels: Float32Array[]; sampleRate: number; settings: Settings; mobile?: boolean; stronger?: boolean; vocalModel?: CompactVocalModel; checkpoint?: string; targetMs?: number; automatic?: boolean; extraIsolation?: boolean }
  | { type: 'analyse'; id: string; channels: Float32Array[]; sampleRate: number }
  | { type: 'release' };
export type WorkerEvent =
  | ({ type: 'progress'; id: string } & Progress)
  | { type: 'result'; id: string; tracks: Track[]; sampleRate: number; metrics: Metrics }
  | { type: 'analysis'; id: string; analysis: Analysis }
  | { type: 'error'; id: string; message: string; retryOnCpu?: boolean; memoryPressure?: boolean };
export const DEFAULT_SETTINGS: Settings = { sourceBpm: 100, targetBpm: 100, semitones: 0, backend: 'auto', overlap: 0.25 };
export const MAX_DURATION = 600;
export const SPLEETER_SAMPLE_RATE = 44100;
export const MOBILE_VOCAL_SAMPLE_RATE = 22050;
export const MAX_FILE_BYTES = 300 * 1024 * 1024;
export const MAX_RESULT_BYTES = 1024 * 1024 * 1024;
