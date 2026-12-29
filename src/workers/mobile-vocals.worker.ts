/// <reference lib="webworker" />
import { MOBILE_VOCAL_SAMPLE_RATE, type WorkerCommand, type WorkerEvent } from '../core/types';
import { isMemoryPressure } from '../inference/errors';
import { separateMobileVocals } from '../inference/mobile-vocals';

const send = (event: WorkerEvent, transfer: Transferable[] = []) => self.postMessage(event, { transfer });

self.onmessage = async ({ data }: MessageEvent<WorkerCommand>) => {
  if (data.type !== 'run' || data.tool !== 'vocals' || !data.vocalModel) return;
  const { id, channels, sampleRate, vocalModel } = data;
  try {
    if (sampleRate !== (vocalModel === 'spleeter' ? 44100 : MOBILE_VOCAL_SAMPLE_RATE) || channels.length < 1 || channels.length > 2 || !channels[0].length || channels.some(channel => channel.length !== channels[0].length)) {
      throw new Error('The mobile vocal model received invalid audio.');
    }
    const { tracks, metrics } = await separateMobileVocals(channels, vocalModel, progress => send({ type: 'progress', id, ...progress }), data.checkpoint, data.automatic ? data.targetMs : undefined, data.extraIsolation, data.stronger);
    const transfer = tracks.flatMap(track => [...track.channels, track.peaks].map(samples => samples.buffer as ArrayBuffer));
    send({ type: 'result', id, tracks, sampleRate, metrics }, [...new Set(transfer)]);
  } catch (error) {
    send({ type: 'error', id, memoryPressure: isMemoryPressure(error), message: error instanceof Error ? error.message : String(error) });
  }
};
