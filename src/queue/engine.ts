import { DEFAULT_SETTINGS, MAX_FILE_BYTES, MAX_RESULT_BYTES, type VocalModel, type Analysis, type AudioResult, type ExportFormat, type MixState, type Operation, type Settings, type Stage, type Tool, type WorkerCommand, type WorkerEvent } from '../core/types';
import { analysisExcerpt, decode, readMetadata, type SongInfo } from '../core/decode';
import { settingsForTool } from '../core/settings';
import { clearDownloadUrls, exportAudio, exportName, prepareDownload, type DownloadTarget } from '../export/download';
import { effectiveGains, initialMix } from '../export/mix';
import { inspectDevice, interruptedRun, markRun, planDevice, type DeviceCapabilities, type DevicePlan } from '../core/device';
import { GpuInferenceError, MemoryPressureError, isMemoryPressure } from '../inference/errors';
import { withDeadline } from '../core/deadline';

import { clearOldSections, checkpointKey, dropCheckpoint, phoneChoice, rememberSpeed } from '../core/phone';
import * as server from './phone-server';

class TooSlow extends Error {}
interface Snapshot {
  extraIsolation: boolean; vocalModel: VocalModel; file?: File; tool: Tool; settings: Settings; analysis?: Analysis; result?: AudioResult;
  revision: number; heardRevision: number | null; mix: MixState; dirty: boolean;
  operation: Operation | null; stage?: Stage; etaSeconds?: number; progress: number; detail: string; error: string;
  devicePlan?: DevicePlan; started?: number; remote?: server.Ready; serverBusy?: boolean; consent?: string; fallback?: string;
  etaAt?: number;
}
const emptyMix = (): MixState => ({ volumes: [], muted: [], solo: null });
const aborted = () => new DOMException('Operation cancelled.', 'AbortError');
export const validTempo = (settings: Settings) => settings.bpmDetected && Number.isFinite(settings.sourceBpm) && settings.sourceBpm >= 20 && settings.sourceBpm <= 400 && Number.isFinite(settings.targetBpm) && settings.targetBpm / settings.sourceBpm >= 0.5 && settings.targetBpm / settings.sourceBpm <= 2 && Number.isFinite(settings.semitones) && Math.abs(settings.semitones) <= 12;

/** Owns exactly one source and one processed result. No background song queue. */
export class ProcessingEngine {
  private snapshot: Snapshot = { extraIsolation: false, vocalModel: 'auto', tool: 'stems', settings: settingsForTool('stems'), revision: 0, heardRevision: null, mix: emptyMix(), dirty: false, operation: null, progress: 0, detail: '', error: '' };
  private listeners = new Set<() => void>();
  private decoded?: Awaited<ReturnType<typeof decode>>;
  private worker?: Worker;
  private pending?: { id: string; reject: (error: Error) => void };
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private idle?: ReturnType<typeof setTimeout>;
  private outputAbort?: AbortController;
  private ask?: (value: boolean) => void;
  private activeJob?: string;
  private capabilities?: DeviceCapabilities;
  private recovering = interruptedRun();
  constructor(tool: Tool = 'stems') {
    this.snapshot.tool = tool;
    this.snapshot.settings = settingsForTool(tool);
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  private emit(change: Partial<Snapshot>) { this.snapshot = { ...this.snapshot, ...change }; this.listeners.forEach(listener => listener()); }
  setNotice = (error: string) => this.emit({ error });
  inspectDevice = async () => {
    const { tool, vocalModel } = this.snapshot;
    const capabilities = await inspectDevice(tool, vocalModel);
    const plan = planDevice(capabilities, capabilities.mobile ? 'auto' : this.snapshot.settings.backend, this.recovering, tool, vocalModel);
    if (this.snapshot.tool === tool && this.snapshot.vocalModel === vocalModel) {
      this.capabilities = capabilities;
      this.emit({ devicePlan: plan });
    }
    return plan;
  };
  private check(token: number) { if (token !== this.generation) throw aborted(); }
  private stop() {
    this.ask?.(false); this.ask = undefined;
    if (this.activeJob) server.revoke(this.activeJob);
    this.activeJob = undefined;
    if (this.snapshot.remote) server.revoke(this.snapshot.remote.key);
    this.emit({ remote: undefined, consent: undefined, serverBusy: false, fallback: undefined });
    markRun(false);
    this.generation++; clearTimeout(this.timer); clearTimeout(this.idle); this.timer = undefined;
    this.worker?.terminate(); this.worker = undefined;
    const pending = this.pending; this.pending = undefined; pending?.reject(aborted());
    this.outputAbort?.abort(); this.outputAbort = undefined;
  }
  cancel = () => { this.stop(); dropCheckpoint(); this.emit({ operation: null, progress: 0, detail: 'Cancelled. You can try again.' }); };
  release = () => { if (!this.pending) { this.worker?.terminate(); this.worker = undefined; clearTimeout(this.idle); } };
  private begin(operation: Operation) { this.stop(); this.emit({ operation, started: Date.now(), stage: undefined, etaSeconds: undefined, error: '', progress: 0, detail: '' }); return this.generation; }
  private fail(error: unknown, token: number) {
    if (token === this.generation) {
      const memoryPressure = error instanceof MemoryPressureError || isMemoryPressure(error);
      if (memoryPressure) this.recovering = true;
      if (this.snapshot.tool === 'vocals' && !memoryPressure && !this.snapshot.serverBusy) dropCheckpoint();
      markRun(memoryPressure); this.release();
      this.emit({ operation: null, serverBusy: false, consent: undefined, progress: 0,
        ...(memoryPressure && this.capabilities ? { devicePlan: planDevice(this.capabilities, this.capabilities.mobile ? 'auto' : this.snapshot.settings.backend, true, this.snapshot.tool, this.snapshot.vocalModel) } : {}),
        error: memoryPressure && this.snapshot.devicePlan?.compactVocalModel
          ? 'This phone ran out of memory. Close other tabs and retry with Automatic or a shorter recording.'
          : memoryPressure ? 'This device ran out of memory. Try a clip of 15 seconds or less; waiting longer cannot fix a memory limit.' : error instanceof Error ? error.message : String(error) });
    }
  }
  clear = (keepSections = false) => {
    if (!keepSections) dropCheckpoint();
    this.stop(); this.decoded = undefined; clearDownloadUrls();
    this.emit({ file: undefined, result: undefined, analysis: undefined, settings: settingsForTool(this.snapshot.tool, { ...DEFAULT_SETTINGS, backend: this.snapshot.settings.backend }), mix: emptyMix(), revision: this.snapshot.revision + 1, heardRevision: null, dirty: false, operation: null, error: '', detail: '' });
  };
  async load(file: File) {
    this.clear(this.recovering);
    if (!file.size || file.size > MAX_FILE_BYTES) { this.emit({ error: !file.size ? 'This file is empty. Choose an audio recording.' : 'Files must be smaller than 300 MiB.' }); return; }
    this.emit({ file, settings: { ...settingsForTool(this.snapshot.tool, this.snapshot.settings), bpmDetected: false } });
    if (this.snapshot.tool === 'tempo') await this.prepareTempo();
  }
  async setTool(tool: Tool) {
    if (tool === this.snapshot.tool) return;
    this.stop(); dropCheckpoint(); this.decoded = undefined; clearDownloadUrls();
    this.capabilities = undefined;
    this.emit({ tool, devicePlan: undefined, settings: settingsForTool(tool, this.snapshot.settings), result: undefined, mix: emptyMix(), dirty: false, revision: this.snapshot.revision + 1, heardRevision: null, operation: null, error: '', detail: '' });
    if (tool === 'tempo' && this.snapshot.file) await this.prepareTempo();
  }
  setIsolation = (extraIsolation: boolean) => {
    if (this.snapshot.operation || this.snapshot.tool !== 'vocals') return;
    this.stop(); clearDownloadUrls();
    this.emit({ extraIsolation, result: undefined, mix: emptyMix(), dirty: false, revision: this.snapshot.revision + 1, error: '' });
  };
  setVocalModel = (vocalModel: VocalModel) => {
    if (this.snapshot.tool !== 'vocals' || this.snapshot.operation || this.snapshot.vocalModel === vocalModel) return;
    this.stop(); this.capabilities = undefined; clearDownloadUrls();
    this.emit({ vocalModel, devicePlan: undefined, result: undefined, mix: emptyMix(), dirty: false, revision: this.snapshot.revision + 1, heardRevision: null, error: '', detail: '', progress: 0 });
    void this.inspectDevice();
  };
  setSettings(update: Partial<Settings>) {
    this.stop();
    const settings = settingsForTool(this.snapshot.tool, { ...this.snapshot.settings, ...update });
    this.emit({ settings, revision: this.snapshot.revision + 1, heardRevision: null, result: undefined, operation: null, error: '', dirty: !!this.snapshot.file,
      devicePlan: this.capabilities ? planDevice(this.capabilities, this.capabilities.mobile ? 'auto' : settings.backend, this.recovering, this.snapshot.tool, this.snapshot.vocalModel) : undefined });
    if (this.snapshot.tool === 'tempo' && this.snapshot.file && this.decoded && validTempo(settings)) {
      this.emit({ operation: 'preview', detail: 'Preparing preview…' });
      this.timer = setTimeout(() => { void this.preview(); }, 400);
    }
  }
  correctKey(key: string, scale: string) {
    this.emit({ analysis: { bpm: this.snapshot.analysis?.bpm ?? null, key: key || null, scale, strength: null } });
  }
  setMix(mix: MixState) { this.emit({ mix, dirty: true }); }
  markHeard(revision: number) { if (revision === this.snapshot.revision && this.snapshot.result && !this.snapshot.operation) this.emit({ heardRevision: revision }); }

  private request(command: WorkerCommand & { id: string }, token: number): Promise<WorkerEvent> {
    this.check(token); clearTimeout(this.idle);
    this.worker ??= command.type === 'run' && command.vocalModel
      ? new Worker(new URL('../workers/mobile-vocals.worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../workers/processing.worker.ts', import.meta.url), { type: 'module' });
    const worker = this.worker;
    return new Promise((resolve, reject) => {
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      const mobile = command.type === 'run' && command.tool !== 'tempo' && command.mobile;
      const watch = (stage?: Stage) => {
        if (!mobile) return;
        clearTimeout(watchdog);
        const timeout = stage === 'processing' ? 300_000 : stage === 'initializing' || stage === 'loading' ? 120_000 : 45_000;
        watchdog = setTimeout(() => {
          if (token !== this.generation || this.pending?.id !== command.id) return;
          this.pending = undefined;
          this.release();
          const providerStalled = (stage === 'initializing' || stage === 'processing') && command.type === 'run' && command.settings.backend === 'webgpu';
          const message = stage === 'downloading' ? 'The model download stalled. Check your connection and try again.'
            : stage === 'processing' ? 'Separation stopped responding. Try again with a shorter recording.'
            : 'Separation could not start on this device. Try again.';
          reject(providerStalled ? new GpuInferenceError(message) : new Error(message));
        }, timeout);
      };
      this.pending = { id: command.id, reject: reason => { clearTimeout(watchdog); reject(reason); } };
      worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => {
        if (token !== this.generation || data.id !== this.pending?.id) return;
        if (data.type === 'progress') {
          watch(data.stage);
          if (command.type === 'run' && command.vocalModel && data.secondsPerSecond) {
            rememberSpeed(command.vocalModel, data.secondsPerSecond);
            // Complete the first useful pass if it can still meet the budget.
            // Only abandon a session if even that lighter result is too slow.
            const localSeconds = command.vocalModel === 'blend' && data.etaSeconds
              ? data.etaSeconds * (1 - 2 * data.progress) / (3 - 2 * data.progress) : data.etaSeconds;
            if (server.enabled() && command.targetMs && localSeconds && Date.now() + localSeconds * 1000 > command.targetMs && data.progress < .45) {
              clearTimeout(watchdog); this.pending = undefined; this.release();
              reject(new TooSlow('Measured separation speed is too slow for this song.')); return;
            }
          }
          const preparing = data.stage !== 'processing' && data.stage !== 'reconstructing';
          const preserve = preparing && this.snapshot.stage !== 'processing' && !data.etaSeconds;
          this.emit({ stage: data.stage, etaAt: preserve ? this.snapshot.etaAt : Date.now(),
            etaSeconds: preserve ? this.snapshot.etaSeconds : data.etaSeconds, progress: data.progress, detail: data.detail });
          return;
        }
        clearTimeout(watchdog);
        this.pending = undefined;
        // Separation's runtime heap must be gone before the player copies PCM.
        if (command.type === 'run' && command.tool !== 'tempo') this.release();
        else this.idle = setTimeout(() => this.release(), 300_000);
        if (data.type === 'error') reject(data.memoryPressure ? new MemoryPressureError(data.message) : data.retryOnCpu ? new GpuInferenceError(data.message) : new Error(data.message)); else resolve(data);
      };
      worker.onerror = event => {
        if (token !== this.generation || this.pending?.id !== command.id) return;
        clearTimeout(watchdog);
        this.pending = undefined;
        reject(new Error(event.message || 'Audio processing stopped. Try again.'));
      };
      const transfer = 'channels' in command ? command.channels.map(channel => channel.buffer as ArrayBuffer) : [];
      try { worker.postMessage(command, [...new Set(transfer)]); watch(); }
      catch (error) { clearTimeout(watchdog); this.pending = undefined; reject(error); }
    });
  }
  async prepareTempo(redetect = false) {
    const file = this.snapshot.file; if (!file) return;
    const token = this.begin('analysing');
    this.emit({ result: undefined, stage: this.decoded ? 'analysing' : 'decoding', detail: 'Finding BPM & key…' });
    try {
      const audio = this.decoded ?? await decode(file, false); this.check(token);
      this.decoded = audio;
      this.emit({ stage: 'analysing' });
      const excerpt = await analysisExcerpt(audio.channels, audio.sampleRate); this.check(token);
      const event = await this.request({ type: 'analyse', id: crypto.randomUUID(), channels: excerpt, sampleRate: 44100 }, token);
      this.check(token); if (event.type !== 'analysis') throw new Error('Analysis did not finish.');
      const bpm = event.analysis.bpm ? Math.round(event.analysis.bpm * 10) / 10 : null;
      const previous = this.snapshot.settings;
      const settings = previous.bpmDetected && !redetect ? previous : { ...previous, sourceBpm: bpm ?? previous.sourceBpm, targetBpm: previous.targetBpm === previous.sourceBpm ? bpm ?? previous.targetBpm : previous.targetBpm, bpmDetected: !!bpm };
      this.emit({ analysis: event.analysis, settings, operation: null, error: bpm ? '' : 'BPM is uncertain. Enter the original BPM to preview.' });
      if (validTempo(settings)) this.setSettings({});
    } catch (error) { this.fail(error, token); }
  }
  async preview() {
    const audio = this.decoded, { file, settings } = this.snapshot;
    if (!audio || !file || !validTempo(settings)) return;
    const token = this.begin('preview');
    this.emit({ result: undefined, detail: 'Rendering your preview…' });
    try {
      const channels = audio.channels.map(channel => channel.slice(0, Math.min(channel.length, audio.sampleRate * 60)));
      const event = await this.request({ type: 'run', id: crypto.randomUUID(), tool: 'tempo', channels, sampleRate: audio.sampleRate, settings }, token);
      this.check(token);
      const result = this.resultFrom(event, file.name);
      this.emit({ result, mix: initialMix(result.tracks, 'tempo'), operation: null, progress: 1, detail: '' });
    } catch (error) { this.fail(error, token); }
  }
  private resultFrom(event: WorkerEvent, name: string): AudioResult {
    if (event.type !== 'result') throw new Error('Audio processing did not finish.');
    return { id: event.id, name, tracks: event.tracks, sampleRate: event.sampleRate, duration: event.tracks[0].channels[0].length / event.sampleRate, metrics: event.metrics };
  }
  answer = (allow: boolean) => { this.ask?.(allow); this.ask = undefined; };
  private serverProgress(token: number): server.Update {
    return (stage, progress, etaSeconds) => {
      this.check(token);
      this.emit({ stage, progress, etaSeconds, etaAt: Date.now() });
    };
  }
  private async follow(job: server.Pending, token: number, signal: AbortSignal) {
    this.activeJob = job.key;
    try {
      this.emit({ started: job.started, serverBusy: true, stage: 'processing', progress: 0, etaSeconds: undefined });
      const remote = await server.follow(job, signal, this.serverProgress(token));
      this.check(token);
      this.activeJob = undefined;
      dropCheckpoint();
      this.emit({ operation: null, serverBusy: false, remote, dirty: true, progress: 1 });
    } catch (error) {
      if (token === this.generation) { server.revoke(job.key); this.activeJob = undefined; }
      throw error;
    }
  }
  resume = async () => {
    void clearOldSections();
    if (this.snapshot.tool !== 'vocals' || this.snapshot.operation || this.snapshot.file) return;
    const job = server.pendingJob();
    if (!job) return;
    const token = this.begin('separating');
    this.outputAbort = new AbortController();
    try { await this.follow(job, token, this.outputAbort.signal); }
    catch (error) { this.fail(error, token); }
  };
  private async offer(file: File, info: SongInfo, reason: string, token: number) {
    this.check(token);
    markRun(false);
    const { signal } = this.outputAbort = new AbortController();
    this.emit({ stage: 'checking', progress: 0, etaSeconds: undefined });
    try {
      if (!await server.available(info.duration, file.size, signal)) return false;
      this.check(token);
      if (!server.permitted()) {
        const allow = await new Promise<boolean>(resolve => { this.ask = resolve; this.emit({ consent: reason }); });
        this.check(token); this.emit({ consent: undefined });
        if (!allow) return false;
        server.allowServer(true);
      }
      this.emit({ serverBusy: true, stage: 'initializing' });
      const job = await server.upload(file, info.duration, this.snapshot.started!, signal, this.serverProgress(token));
      this.check(token);
      await this.follow(job, token, signal);
      return true;
    } catch (error) {
      this.check(token);
      this.emit({ serverBusy: false, fallback: (error instanceof Error ? error.message : 'Server unavailable.') });
      return false;
    }
  }
  async separate(stronger = false) {
    const { file, tool, settings } = this.snapshot; if (!file || tool === 'tempo') return;
    const token = this.begin('separating');
    this.decoded = undefined; this.emit({ result: undefined, mix: emptyMix(), detail: 'Reading your audio…' });
    let info: SongInfo | undefined, targetMs: number | undefined;
    const runAttempt = async (plan: DevicePlan) => {
      this.check(token);
      if (!plan.allowed) throw new Error(plan.reason);
      markRun(true);
      this.emit({ stage: 'decoding', serverBusy: false, progress: 0 });
      const decoding = info ? decode(file, plan.compactVocalModel === 'spleeter' ? 'spleeter' : 'mobile-vocals', plan, info) : decode(file, true, plan);
      const audio = await (plan.capabilities.mobile ? withDeadline(decoding, 45_000, 'This browser stopped responding while reading the audio. Try a local WAV or MP3 file.') : decoding);
      this.check(token);
      if (audio.channels[0].length * 8 * (tool === 'stems' ? 4 : 2) > Math.min(MAX_RESULT_BYTES, plan.maxResultBytes)) throw new Error('This result exceeds this device\'s audio memory budget. Choose a shorter song.');
      this.emit({ stage: 'loading' });
      const event = await this.request({ type: 'run', id: crypto.randomUUID(), tool, channels: audio.channels, sampleRate: audio.sampleRate,
        settings: { ...settingsForTool(tool, settings), backend: plan.backend, lowMemory: plan.lowMemory },
        vocalModel: plan.compactVocalModel,
        ...(plan.compactVocalModel ? { stronger, checkpoint: checkpointKey(), extraIsolation: this.snapshot.extraIsolation, targetMs, automatic: this.snapshot.vocalModel === 'auto' } : {}),
        ...(plan.capabilities.mobile ? { mobile: true } : {}) }, token);
      this.check(token); const raw = this.resultFrom(event, file.name);
      const order = tool === 'stems' ? ['Vocals', 'Drums', 'Bass', 'Other'] : ['Vocals', 'Instrumental'];
      const result = { ...raw, tracks: [...raw.tracks].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)) };
      if (plan.compactVocalModel) {
        dropCheckpoint();
        if (result.metrics.segments >= 3 && result.metrics.inferenceMs > 0 && !result.metrics.restoredSegments && !this.recovering && !this.snapshot.fallback) {
          const completed = result.metrics.profile === 'umxhq-mobile-vocals-clean-v1' ? 'open-unmix-clean' : plan.compactVocalModel;
          rememberSpeed(completed, result.metrics.inferenceMs / 1000 / result.duration);
        }
      }
      this.recovering = false;
      this.emit({ devicePlan: { ...plan, recovering: false }, result, mix: initialMix(result.tracks, tool), dirty: true, operation: null, progress: 1, detail: '' });
      markRun(false);
    };
    const run = async () => {
      let plan = await this.inspectDevice(); this.check(token);
      if (plan.compactVocalModel && plan.capabilities.mobile && tool === 'vocals') {
        this.emit({ stage: 'checking' });
        info = await withDeadline(readMetadata(file), 15000, 'Could not read the song length. Try an MP3 or WAV.');
        this.check(token);
        const choice = phoneChoice(plan.capabilities, info, this.snapshot.vocalModel, this.recovering);
        const automatic = this.snapshot.vocalModel === 'auto';
        if (choice.reason && automatic && server.enabled()) {
          if (await this.offer(file, info, choice.reason, token)) return;
          this.check(token);
        } else if (automatic && (server.enabled() || choice.model === 'blend')) targetMs = this.snapshot.started! + choice.target * 1000;
        if (!choice.allowed) throw new Error([choice.reason, this.snapshot.fallback, 'Try a shorter song or a lighter model on this device.'].filter(Boolean).join(' '));
        plan = planDevice(plan.capabilities, 'wasm', this.recovering, tool, choice.model);
        this.emit({ devicePlan: plan, etaSeconds: choice.estimate, etaAt: Date.now() });
      }
      this.emit({ detail: `${plan.label} · ${plan.backend === 'webgpu' ? 'GPU' : 'CPU'} · Reading your audio…` });
      try { await runAttempt(plan); }
      catch (error) {
        if (info && (plan.compactVocalModel === 'blend' || plan.compactVocalModel === 'spleeter') && this.snapshot.vocalModel === 'auto'
          && (this.snapshot.stage !== 'decoding' || error instanceof MemoryPressureError) && !(error instanceof TooSlow)) {
          this.check(token); this.release();
          const light = planDevice(plan.capabilities, 'wasm', this.recovering, tool, 'open-unmix-clean');
          this.emit({ devicePlan: light, fallback: 'Retrying with a smaller model.' });
          targetMs = undefined;
          await runAttempt(light);
          return;
        }
        if (error instanceof TooSlow && info) {
          if (await this.offer(file, info, error.message, token)) return;
          if (plan.compactVocalModel === 'blend') plan = planDevice(plan.capabilities, 'wasm', false, tool, 'open-unmix-clean');
          this.check(token); targetMs = undefined;
          this.emit({ devicePlan: plan });
          await runAttempt(plan);
          return;
        }
        if (!(error instanceof GpuInferenceError) || settings.backend !== 'auto' || plan.backend !== 'webgpu') throw error;
        this.check(token); this.release();
        const fallback = planDevice(plan.capabilities, 'wasm', this.recovering, tool);
        this.emit({ devicePlan: fallback, progress: 0, detail: 'The GPU could not finish. Retrying once on CPU with conservative limits…' });
        await runAttempt(fallback);
      }
    };
    try {
      if (navigator.locks) await navigator.locks.request('audio-lab-processing', { ifAvailable: true }, async lock => {
        if (!lock) throw new Error('Audio is processing in another tab. Wait for it to finish, then try again.');
        await run();
      }); else await run();
    } catch (error) { this.fail(error, token); }
  }
  async preparePair(ready: (file: File) => void) {
    const { result, devicePlan, tool, operation } = this.snapshot;
    if (!result || operation || tool !== 'vocals' || !devicePlan?.capabilities.mobile) return;
    const token = this.begin('encoding');
    const controller = new AbortController();
    this.outputAbort = controller;
    try {
      this.emit({ detail: 'Packing both WAV files.' });
      const { packPair } = await import('../export/pair');
      this.check(token);
      const file = await packPair(result, controller.signal, progress => {
        if (token === this.generation) this.emit({ progress });
      });
      this.check(token);
      ready(file);
      this.emit({ operation: null, progress: 1, detail: 'ZIP ready.' });
    } catch (error) { this.fail(error, token); }
    finally { if (this.outputAbort === controller) this.outputAbort = undefined; }
  }
  async download(format: ExportFormat, trackIndex?: number, ready?: (file: File) => void) {
    const snapshot = this.snapshot, { file, settings } = snapshot;
    if (!file || !snapshot.result || snapshot.operation) return;
    if (snapshot.tool === 'tempo' && snapshot.heardRevision !== snapshot.revision) { this.setNotice('Play the latest preview before downloading.'); return; }
    const token = this.begin(snapshot.tool === 'tempo' ? 'rendering' : 'encoding');
    const controller = new AbortController(); this.outputAbort = controller;
    let target: DownloadTarget | undefined, encoding = false;
    try {
      const samples = snapshot.tool === 'tempo' && this.decoded ? Math.round(this.decoded.channels[0].length * settings.sourceBpm / settings.targetBpm) : snapshot.result.tracks[0].channels[0].length;
      if (samples * 8 > MAX_RESULT_BYTES) throw new Error('This rendered result exceeds the audio memory budget. Choose a shorter song or faster tempo.');
      const label = trackIndex === undefined ? snapshot.tool === 'tempo' ? 'Processed' : 'Mix' : snapshot.result.tracks[trackIndex].name;
      // Open large-file pickers while the download click still has user activation.
      target = await prepareDownload(exportName(file.name, label), format, samples * 8 + 58, ready); this.check(token);
      let result = snapshot.result;
      if (snapshot.tool === 'tempo') {
        if (!this.decoded) throw new Error('Reload the source audio to render it.');
        this.emit({ detail: 'Applying your settings to the full track…' });
        const event = await this.request({ type: 'run', id: crypto.randomUUID(), tool: 'tempo', channels: this.decoded.channels.map(channel => channel.slice()), sampleRate: this.decoded.sampleRate, settings }, token);
        this.check(token); result = this.resultFrom(event, file.name);
      }
      const gains = trackIndex === undefined ? effectiveGains(snapshot.mix) : [1];
      if (trackIndex !== undefined) result = { ...result, tracks: [result.tracks[trackIndex]] };
      this.emit({ operation: 'encoding', progress: 0, detail: `Creating ${format.toUpperCase()}…` }); encoding = true;
      await exportAudio(result, gains, format, target, controller.signal, progress => { if (token === this.generation) this.emit({ progress }); });
      this.check(token);
      this.emit({ operation: null, progress: 1, detail: 'Download ready.', ...(trackIndex === undefined ? { dirty: false } : {}) });
    } catch (error) {
      if (target && !encoding) await target.writable.abort(error).catch(() => {});
      if (!(error instanceof DOMException && error.name === 'AbortError')) this.fail(error, token);
      else if (token === this.generation) this.emit({ operation: null });
    } finally { if (this.outputAbort === controller) this.outputAbort = undefined; }
  }
}
// Choose the tool before React mounts the importer: pairing consumes its hash
// token on mount, so a second initial mount would otherwise collapse that form.
const entry = typeof location === 'undefined' ? '' : location.hash.slice(1).split('?')[0];
export const engine = new ProcessingEngine(entry === 'tempo' || entry === 'vocals' ? entry : 'stems');
