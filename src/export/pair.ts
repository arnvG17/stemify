import { BlobWriter, ZipWriter } from '@zip.js/zip.js';
import type { AudioResult } from '../core/types';
import { checkAbort } from '../core/abort';
import { safeName, wavStream } from './wav';

// Store the WAV streams sequentially. Avoid keeping a second set of PCM buffers.
export async function packPair(result: AudioResult, signal: AbortSignal, progress: (fraction: number) => void) {
  const zip = new ZipWriter(new BlobWriter('application/zip'), { level: 0, useWebWorkers: false });
  const base = safeName(result.name);
  for (const [index, track] of result.tracks.entries()) {
    checkAbort(signal);
    const size = 58 + 4 * track.channels.length * track.channels[0].length;
    await zip.add(`${base} - ${track.name}.wav`, wavStream(track.channels, result.sampleRate), {
      signal, onprogress: bytes => progress((index + bytes / size) / result.tracks.length),
    });
  }
  checkAbort(signal);
  return new File([await zip.close()], base + ' - stems.zip', { type: 'application/zip' });
}
