import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type WorkerCommand, type WorkerEvent } from '../src/core/types';
import { decode, analysisExcerpt } from '../src/core/decode';
import { ProcessingEngine } from '../src/queue/engine';
import { exportAudio, prepareDownload } from '../src/export/download';
import { inspectDevice } from '../src/core/device';

vi.mock('../src/core/decode', () => ({ decode: vi.fn(), analysisExcerpt: vi.fn(async (channels: Float32Array[]) => channels.map(c => c.slice())) }));
vi.mock('../src/export/download', () => ({ clearDownloadUrls: vi.fn(), exportAudio: vi.fn(async () => {}), exportName: (name: string, label: string) => name + label, prepareDownload: vi.fn() }));
vi.mock('../src/core/device', async importOriginal => ({ ...await importOriginal<typeof import('../src/core/device')>(), inspectDevice: vi.fn() }));
const analysis = { bpm: 120, key: 'C', scale: 'major', strength: 0.8 };
type Command = Exclude<WorkerCommand, { type: 'release' }>;
class WorkerStub {
  static instances: WorkerStub[] = [];
  static commands: Command[] = [];
  static respond = true;
  static failure = '';
  static retryOnCpu = false;
  static memoryPressure = false;
  onmessage?: (event: { data: WorkerEvent }) => void;
  onerror?: (event: { message: string }) => void;
  command?: Command;
  terminated = false;
  constructor() { WorkerStub.instances.push(this); }
  postMessage(command: Command) {
    this.command = command; WorkerStub.commands.push(command);
    if (WorkerStub.respond) queueMicrotask(() => this.finish());
  }
  terminate() { this.terminated = true; }
  finish() {
    const command = this.command!;
    if (WorkerStub.failure) { const message = WorkerStub.failure; if (WorkerStub.retryOnCpu) WorkerStub.failure = ''; this.onmessage?.({ data: { type: 'error', id: command.id, message, retryOnCpu: WorkerStub.retryOnCpu, memoryPressure: WorkerStub.memoryPressure } }); return; }
    if (command.type === 'analyse') this.onmessage?.({ data: { type: 'analysis', id: command.id, analysis } });
    else {
      const names = command.tool === 'stems' ? ['Drums', 'Bass', 'Other', 'Vocals'] : command.tool === 'vocals' ? ['Vocals', 'Instrumental'] : ['Processed'];
      this.onmessage?.({ data: { type: 'result', id: command.id, tracks: names.map(name => ({ name, channels: command.channels, peaks: new Float32Array(2) })), sampleRate: command.sampleRate, metrics: { elapsedMs: 1, loadMs: 0, inferenceMs: 0, segments: 0, engine: 'test' } } });
    }
  }
}
const engines: ProcessingEngine[] = [];
const audio = (seconds = 2, rate = 44100) => ({ channels: [new Float32Array(rate * seconds), new Float32Array(rate * seconds)], sampleRate: rate, sourceRate: rate, duration: seconds });
const file = (name = 'song.wav') => new File(['fixture'], name);
async function setup(tempo = false) {
  const engine = new ProcessingEngine(); engines.push(engine);
  if (tempo) await engine.setTool('tempo');
  await engine.load(file());
  return engine;
}
beforeEach(() => {
  vi.useFakeTimers(); WorkerStub.instances = []; WorkerStub.commands = []; WorkerStub.respond = true; WorkerStub.failure = ''; WorkerStub.retryOnCpu = false; WorkerStub.memoryPressure = false;
  vi.mocked(inspectDevice).mockReset().mockResolvedValue({ mobile: false, memoryGiB: 8, cores: 8, gpu: true });
  vi.mocked(decode).mockReset().mockResolvedValue(audio());
  vi.mocked(prepareDownload).mockReset().mockImplementation(async () => ({ writable: new WritableStream(), finish() {} }));
  vi.mocked(exportAudio).mockClear();
  vi.stubGlobal('Worker', WorkerStub); vi.stubGlobal('navigator', {});
});
afterEach(() => { engines.splice(0).forEach(engine => engine.clear()); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('owns one source and replaces it without creating a queue', async () => {
  const engine = await setup(); await engine.load(file('new.wav'));
  expect(engine.getSnapshot().file?.name).toBe('new.wav');
  expect(decode).not.toHaveBeenCalled();
});
it('ignores decoding that completes after source replacement', async () => {
  const engine = new ProcessingEngine(); engines.push(engine); await engine.setTool('tempo');
  let resolve!: (value: ReturnType<typeof audio>) => void;
  vi.mocked(decode).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const old = engine.load(file('old.wav'));
  await engine.setTool('stems'); await engine.load(file('new.wav')); resolve(audio()); await old;
  expect(engine.getSnapshot().file?.name).toBe('new.wav');
  expect(engine.getSnapshot().result).toBeUndefined(); expect(WorkerStub.commands).toHaveLength(0);
});
it('terminates cancelled analysis and ignores its late response', async () => {
  WorkerStub.respond = false;
  const engine = new ProcessingEngine(); engines.push(engine); await engine.setTool('tempo');
  const loading = engine.load(file()); await Promise.resolve(); await Promise.resolve();
  const worker = WorkerStub.instances[0]; engine.clear(); worker.finish(); await loading;
  expect(worker.terminated).toBe(true); expect(engine.getSnapshot().file).toBeUndefined();
  expect(engine.getSnapshot().result).toBeUndefined();
});
it('debounces changed settings and retains the original-rate source for preview and export', async () => {
  vi.mocked(decode).mockResolvedValue(audio(65, 48000));
  const engine = await setup(true);
  engine.setSettings({ sourceBpm: 100, targetBpm: 110 }); engine.setSettings({ targetBpm: 125 });
  await vi.advanceTimersByTimeAsync(399);
  expect(WorkerStub.commands.filter(c => c.type === 'run')).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  const runs = WorkerStub.commands.filter(c => c.type === 'run');
  expect(runs).toHaveLength(1); expect(runs[0]).toMatchObject({ sampleRate: 48000, settings: { targetBpm: 125 } });
  expect(runs[0].channels[0]).toHaveLength(60 * 48000);
  expect(analysisExcerpt).toHaveBeenCalled();
  await engine.download('wav'); expect(exportAudio).not.toHaveBeenCalled();
  engine.markHeard(engine.getSnapshot().revision);
  await engine.download('wav');
  const full = WorkerStub.commands.filter(c => c.type === 'run').at(-1)!;
  expect(full.channels[0]).toHaveLength(65 * 48000); expect(exportAudio).toHaveBeenCalledOnce();
});
it('invalidates heard previews immediately and discards stale worker output', async () => {
  const engine = await setup(true); await vi.advanceTimersByTimeAsync(400);
  engine.markHeard(engine.getSnapshot().revision);
  WorkerStub.respond = false; engine.setSettings({ targetBpm: 125 }); await vi.advanceTimersByTimeAsync(400);
  const stale = WorkerStub.instances.at(-1)!;
  engine.setSettings({ targetBpm: 130 }); stale.finish();
  expect(engine.getSnapshot().heardRevision).toBeNull(); expect(engine.getSnapshot().result).toBeUndefined();
  WorkerStub.respond = true; await vi.advanceTimersByTimeAsync(400);
  expect(engine.getSnapshot().settings.targetBpm).toBe(130); expect(engine.getSnapshot().result).toBeDefined();
});
it('does not render invalid tempo values or allow stale downloads', async () => {
  const engine = await setup(true); engine.setSettings({ targetBpm: 0 });
  await vi.advanceTimersByTimeAsync(1000); await engine.download('mp3');
  expect(WorkerStub.commands.filter(c => c.type === 'run')).toHaveLength(0); expect(exportAudio).not.toHaveBeenCalled();
});
it.each(['stems', 'vocals'] as const)('honors CPU selection while preserving the overlap for %s', async tool => {
  const engine = await setup(); await engine.setTool(tool);
  engine.setSettings({ backend: 'wasm', overlap: 0.75 }); await engine.separate();
  expect(WorkerStub.commands.at(-1)).toMatchObject({ tool, settings: { backend: 'wasm', overlap: 0.25, lowMemory: true } });
  expect(WorkerStub.instances.at(-1)?.terminated).toBe(true);
  expect(engine.getSnapshot().mix.solo).toBeNull();
  expect(engine.getSnapshot().mix.muted).toEqual(tool === 'vocals' ? [0] : []);
});
it('does not retry ordinary errors as GPU failures', async () => {
  const engine = await setup(); WorkerStub.failure = 'WebGPU unavailable'; await engine.separate();
  expect(WorkerStub.commands).toHaveLength(1); expect(engine.getSnapshot().error).toBe('WebGPU unavailable');
});
it('retries a provider failure once on CPU in a fresh worker, decoding the transferred source again', async () => {
  const engine = await setup(); WorkerStub.failure = 'GPU device lost'; WorkerStub.retryOnCpu = true;
  await engine.separate();
  expect(WorkerStub.commands).toHaveLength(2); expect(decode).toHaveBeenCalledTimes(2);
  expect(WorkerStub.commands[0]).toMatchObject({ settings: { backend: 'webgpu', overlap: 0.25 } });
  expect(WorkerStub.commands[1]).toMatchObject({ settings: { backend: 'wasm', lowMemory: true, overlap: 0.25 } });
  expect(WorkerStub.instances.every(worker => worker.terminated)).toBe(true); expect(engine.getSnapshot().result).toBeDefined();
});
it('restarts a stalled phone GPU initialization on CPU', async () => {
  vi.mocked(inspectDevice).mockResolvedValue({ mobile: true, memoryGiB: 4, cores: 4, gpu: true });
  WorkerStub.respond = false;
  const engine = await setup();
  const running = engine.separate();
  await vi.advanceTimersByTimeAsync(0);
  const gpu = WorkerStub.instances[0];
  gpu.onmessage?.({ data: { type: 'progress', id: gpu.command!.id, stage: 'initializing', progress: 0, detail: 'Starting GPU separation' } });
  WorkerStub.respond = true;
  await vi.advanceTimersByTimeAsync(120_000);
  await running;
  expect(gpu.terminated).toBe(true);
  expect(WorkerStub.commands).toHaveLength(2);
  expect(WorkerStub.commands[1]).toMatchObject({ mobile: true, settings: { backend: 'wasm', lowMemory: true } });
  expect(engine.getSnapshot().result?.tracks).toHaveLength(4);
});

it.each([true, false])('bounds a stalled model download only on phones (mobile: %s)', async mobile => {
  vi.mocked(inspectDevice).mockResolvedValue({ mobile, memoryGiB: 8, cores: 8, gpu: true });
  WorkerStub.respond = false;
  const engine = await setup();
  const running = engine.separate();
  await vi.advanceTimersByTimeAsync(0);
  const worker = WorkerStub.instances[0];
  worker.onmessage?.({ data: { type: 'progress', id: worker.command!.id, stage: 'downloading', progress: 0.1, detail: 'Downloading model' } });
  await vi.advanceTimersByTimeAsync(30_000);
  worker.onmessage?.({ data: { type: 'progress', id: worker.command!.id, stage: 'downloading', progress: 0.2, detail: 'Downloading model' } });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(worker.terminated).toBe(false);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(worker.terminated).toBe(mobile);
  expect(WorkerStub.commands).toHaveLength(1);
  if (mobile) expect(engine.getSnapshot().error).toContain('download stalled');
  else { worker.finish(); expect(engine.getSnapshot().error).toBe(''); }
  await running;
});
it('refuses a known memory constrained device before decoding audio or creating a worker', async () => {
  vi.mocked(inspectDevice).mockResolvedValue({ mobile: true, memoryGiB: 2, cores: 8, gpu: true });
  const engine = await setup(); await engine.separate();
  expect(decode).not.toHaveBeenCalled(); expect(WorkerStub.commands).toHaveLength(0);
  expect(engine.getSnapshot().error).toContain('too little memory');
});
it('does not retry memory pressure and enables recovery memory settings', async () => {
  const engine = await setup(); WorkerStub.failure = 'allocation failed'; WorkerStub.memoryPressure = true;
  await engine.separate();
  expect(WorkerStub.commands).toHaveLength(1);
  expect(engine.getSnapshot().devicePlan).toMatchObject({ recovering: true, maxDuration: 600, lowMemory: true });
  expect(engine.getSnapshot().error).toContain('ran out of memory');
});
it.each([true, false])('processes a longer recording in reduced-memory mode with GPU availability %s', async gpu => {
  vi.mocked(inspectDevice).mockResolvedValue({ mobile: true, memoryGiB: 4, cores: 4, gpu });
  vi.mocked(decode).mockResolvedValue(audio(90));
  const engine = await setup(); await engine.separate();
  expect(decode).toHaveBeenCalledWith(expect.any(File), true, expect.objectContaining({ maxDuration: 600, maxResultBytes: 1024 ** 3, lowMemory: true }));
  expect(engine.getSnapshot().result?.duration).toBe(90);
  expect(engine.getSnapshot().error).toBe('');
});
it('keeps an explicitly chosen backend when replacing the source recording', async () => {
  const engine = await setup(); engine.setSettings({ backend: 'wasm' }); await engine.load(file('next.wav'));
  expect(engine.getSnapshot().settings.backend).toBe('wasm');
});
it('checks cancellation after an outstanding device probe', async () => {
  let complete!: (value: Awaited<ReturnType<typeof inspectDevice>>) => void;
  vi.mocked(inspectDevice).mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const engine = await setup(), running = engine.separate(); engine.cancel();
  complete({ mobile: false, memoryGiB: 8, cores: 8, gpu: true }); await running;
  expect(decode).not.toHaveBeenCalled(); expect(engine.getSnapshot().result).toBeUndefined();
});
it('exports stems at original levels and final mix with gain/mute/solo settings', async () => {
  const engine = await setup(); await engine.separate();
  engine.setMix({ volumes: [0.5, 1.25, 1, 0], muted: [2], solo: null });
  await engine.download('mp3', 1);
  expect(vi.mocked(exportAudio).mock.calls[0][1]).toEqual([1]); expect(engine.getSnapshot().dirty).toBe(true);
  await engine.download('wav');
  expect(vi.mocked(exportAudio).mock.calls[1][1]).toEqual([0.5, 1.25, 0, 0]); expect(engine.getSnapshot().dirty).toBe(false);
});
it('recovers after a failed transfer', async () => {
  const engine = await setup();
  vi.spyOn(WorkerStub.prototype, 'postMessage').mockImplementationOnce(() => { throw new Error('Transfer failed'); });
  await engine.separate(); expect(engine.getSnapshot().error).toContain('Transfer failed');
  await engine.separate(); expect(engine.getSnapshot().result).toBeDefined();
});
it('keeps tempo settings independent of the separation recipe', () => {
  const engine = new ProcessingEngine(); engines.push(engine);
  void engine.setTool('tempo'); engine.setSettings({ ...DEFAULT_SETTINGS, backend: 'wasm', overlap: 0.5, targetBpm: 90 });
  expect(engine.getSnapshot().settings).toMatchObject({ backend: 'wasm', overlap: 0.5, targetBpm: 90 });
});

it('redetects the original BPM while preserving a deliberately chosen target', async () => {
  const engine = await setup(true);
  engine.setSettings({ sourceBpm: 100, targetBpm: 125, bpmDetected: true });
  await engine.prepareTempo(true);
  expect(engine.getSnapshot().settings).toMatchObject({ sourceBpm: 120, targetBpm: 125, bpmDetected: true });
});

it('shows reading audio only during decoding, then follows model progress', async () => {
  WorkerStub.respond = false;
  const engine = await setup(), stages: (string | undefined)[] = [];
  const unsubscribe = engine.subscribe(() => stages.push(engine.getSnapshot().stage));
  const running = engine.separate();
  await vi.advanceTimersByTimeAsync(0);
  expect(stages).toContain('decoding');
  expect(engine.getSnapshot().stage).toBe('loading');
  const worker = WorkerStub.instances[0];
  worker.onmessage?.({ data: { type: 'progress', id: worker.command!.id, stage: 'processing', progress: .5, detail: 'Separating audio' } });
  expect(engine.getSnapshot()).toMatchObject({ stage: 'processing', progress: .5, detail: 'Separating audio' });
  worker.finish(); await running; unsubscribe();
  expect(engine.getSnapshot().operation).toBeNull();
});
