/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import { separateStudioVocals } from '../inference/studio-vocals';
import type { WorkerCommand, WorkerEvent } from '../core/types';
import { isMemoryPressure } from '../inference/errors';
const send = (event: WorkerEvent, transfer: Transferable[] = []) => self.postMessage(event, { transfer });
let busy = false;
self.onmessage = async ({ data }: MessageEvent<WorkerCommand>) => {
  if (data.type !== 'run' || data.tool !== 'vocals' || busy) return;
  busy = true;
  try {
    const { tracks, metrics } = await separateStudioVocals(data.channels, data.settings, progress => send({ type: 'progress', id: data.id, ...progress }), !!data.mobile, ort);
    const transfer = tracks.flatMap(track => [...track.channels.map(channel => channel.buffer as ArrayBuffer), track.peaks.buffer as ArrayBuffer]);
    send({ type: 'result', id: data.id, tracks, sampleRate: 44100, metrics }, [...new Set(transfer)]);
  } catch (error) {
    send({ type: 'error', id: data.id, message: error instanceof Error ? error.message : String(error), memoryPressure: isMemoryPressure(error) });
  } finally { busy = false; }
};
