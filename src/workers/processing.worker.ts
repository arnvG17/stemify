/// <reference lib="webworker" />
import { separate, releaseSession } from '../inference/separate';
import { stretchAudio } from '../dsp/stretch';
import { analyse } from '../analysis/analyse';
import { makePeaks } from '../inference/segments';
import { settingsForTool } from '../core/settings';
import { GpuInferenceError, isMemoryPressure } from '../inference/errors';
import type { WorkerCommand, WorkerEvent, Track } from '../core/types';
const send = (event: WorkerEvent, transfer: Transferable[] = []) => self.postMessage(event, { transfer });
let busy = false;
self.onmessage = async ({ data }: MessageEvent<WorkerCommand>) => {
  if (data.type === 'release') { if (!busy) await releaseSession(); return; }
  if (busy) { send({ type: 'error', id: data.id, message: 'Another job is already running in this worker.' }); return; }
  busy = true;
  const started = performance.now();
  try {
    if (data.type === 'analyse') { send({ type: 'analysis', id: data.id, analysis: await analyse(data.channels, data.sampleRate) }); return; }
    let tracks: Track[], metrics;
    if (data.tool === 'tempo') {
      send({ type: 'progress', id: data.id, stage: 'processing', progress: 0, detail: 'Rendering tempo and pitch with Signalsmith…', engine: 'CPU · Signalsmith WASM' });
      const channels = await stretchAudio(data.channels, data.sampleRate, data.settings, progress => send({ type: 'progress', id: data.id, stage: 'processing', progress, detail: 'Rendering transformed audio…', engine: 'CPU · Signalsmith WASM' }));
      tracks = [{ name: 'Processed', channels, peaks: makePeaks(channels) }];
      metrics = { elapsedMs: performance.now() - started, inferenceMs: 0, loadMs: 0, engine: 'CPU · Signalsmith WASM', segments: 0 };
    } else ({ tracks, metrics } = await separate(data.channels, settingsForTool(data.tool, data.settings), data.tool === 'vocals', progress => send({ type: 'progress', id: data.id, ...progress }), data.mobile));
    const transfer = tracks.flatMap(track => [...track.channels.map(c => c.buffer as ArrayBuffer), track.peaks.buffer as ArrayBuffer]);
    send({ type: 'result', id: data.id, tracks, sampleRate: data.sampleRate, metrics }, [...new Set(transfer)]);
  } catch (error) {
    const memoryPressure = isMemoryPressure(error);
    send({ type: 'error', id: data.id, memoryPressure,
      message: memoryPressure ? 'This device ran out of memory while processing. Try a clip of 15 seconds or less. Waiting longer cannot fix a memory limit.' : error instanceof Error ? error.message : String(error),
      retryOnCpu: !memoryPressure && error instanceof GpuInferenceError });
  }
  finally { busy = false; }
};
