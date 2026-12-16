/// <reference lib="webworker" />
import { createEncoder } from 'wasm-media-encoders';
import mp3Wasm from 'wasm-media-encoders/wasm/mp3?url';
import { mixBlock } from '../export/mix';
import { interleave } from '../export/wav';
import type { ExportFormat } from '../core/types';

type Command = { id: number } & (
  | { type: 'init'; format: ExportFormat; sampleRate: number; channels: number }
  | { type: 'peak' | 'encode'; tracks: Float32Array[][]; gains: number[]; attenuation: number }
  | { type: 'finish' });
let encoder: Awaited<ReturnType<typeof createEncoder>> | undefined;
self.onmessage = async ({ data }: MessageEvent<Command>) => {
  try {
    let bytes: Uint8Array<ArrayBufferLike> = new Uint8Array(), peak = 0;
    if (data.type === 'init') {
      if (data.format === 'mp3') {
        encoder = await createEncoder('audio/mpeg', mp3Wasm);
        encoder.configure({ sampleRate: data.sampleRate, channels: data.channels as 1 | 2, bitrate: 320, outputSampleRate: 44100 });
      }
    } else if (data.type === 'finish') bytes = encoder?.finalize().slice() ?? bytes;
    else {
      const channels = mixBlock(data.tracks, data.gains);
      if (data.type === 'peak') for (const channel of channels) for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
      else {
        if (encoder) {
          for (const channel of channels) for (let i = 0; i < channel.length; i++) channel[i] *= data.attenuation;
          bytes = encoder.encode(channels).slice();
        } else bytes = interleave(channels, 0, channels[0].length);
      }
    }
    self.postMessage({ id: data.id, bytes, peak }, { transfer: [bytes.buffer] });
  } catch (error) { self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) }); }
};
