import { parseBlob } from 'music-metadata';
import { MAX_DURATION, MAX_FILE_BYTES, MOBILE_VOCAL_SAMPLE_RATE, SPLEETER_SAMPLE_RATE } from './types';

export class AudioDecodeUnavailable extends Error {}

type AudioGlobals = typeof globalThis & { webkitOfflineAudioContext?: typeof OfflineAudioContext };

export function offlineAudioContext() {
  return globalThis.OfflineAudioContext ?? (globalThis as AudioGlobals).webkitOfflineAudioContext;
}

function offlineContext(channels: number, frames: number, sampleRate: number) {
  const Context = offlineAudioContext();
  if (!Context) throw new AudioDecodeUnavailable('Audio decoding is unavailable in this browser.');
  try { return new Context(channels, frames, sampleRate); }
  catch { throw new AudioDecodeUnavailable('This browser could not initialize its audio decoder.'); }
}

/** Resample only the representative analysis excerpt, never the full source. */
export async function analysisExcerpt(channels: Float32Array[], sampleRate: number): Promise<Float32Array[]> {
  const length = Math.min(channels[0].length, sampleRate * 90), offset = Math.floor((channels[0].length - length) / 2);
  const excerpt = channels.map(channel => channel.slice(offset, offset + length));
  if (sampleRate === 44100) return excerpt;
  const context = offlineContext(channels.length, Math.max(1, Math.round(length * 44100 / sampleRate)), 44100);
  const buffer = context.createBuffer(channels.length, length, sampleRate);
  excerpt.forEach((channel, i) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, i));
  const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination); source.start();
  const rendered = await context.startRendering();
  return channels.map((_, i) => rendered.getChannelData(i).slice());
}
export async function readMetadata(file: File, limits?: { maxDuration: number; maxFileBytes: number }) {
  if (file.size === 0) throw new Error('This file is empty. Choose an audio recording.');
  if (file.size > MAX_FILE_BYTES) throw new Error('Files must be smaller than 300 MiB.');
  if (limits && file.size > limits.maxFileBytes) throw new Error(`This device's processing mode allows files up to ${Math.round(limits.maxFileBytes / 1024 ** 2)} MiB. Choose a smaller recording.`);
  const maxDuration = Math.min(MAX_DURATION, limits?.maxDuration ?? MAX_DURATION);
  let duration: number | undefined, sourceRate = 44100, count = 2;
  try {
    const { format } = await parseBlob(file, { skipCovers: true });
    duration = format.duration; sourceRate = format.sampleRate || 44100; count = format.numberOfChannels || 2;
    if (!duration || duration < 0 || !Number.isFinite(duration)) throw new Error('Cannot establish a safe audio duration. Try a WAV or MP3 file.');
  } catch (error) { throw new Error(`Could not read audio metadata. ${error instanceof Error ? error.message : 'Try WAV, MP3 or FLAC.'}`); }
  // MP3 metadata may include a few encoder-padding frames. Enforce the exact
  // duration again after gapless decoding, without rejecting an exact 10:00 song.
  if (duration > MAX_DURATION + 0.1) throw new Error('This song is longer than 10 minutes. Choose a shorter recording.');
  if (duration > maxDuration + 0.1) throw new Error(`This device's processing mode allows clips up to ${maxDuration} seconds to reduce memory use. Choose a shorter clip. Your recording has not been trimmed.`);
  if (count > 2) throw new Error('Choose a mono or stereo file. Multichannel input is not supported yet.');
  if (sourceRate < 8000 || sourceRate > 192000) throw new Error('Choose audio with a sample rate between 8 and 192 kHz.');
  return { duration, sourceRate, count, maxDuration, bytes: file.size };
}
export type SongInfo = Awaited<ReturnType<typeof readMetadata>>;
export class AudioDecodeError extends Error {}

export async function decode(file: File, mode: boolean | 'mobile-vocals' | 'convert-mp3' | 'spleeter' = true, limits?: { maxDuration: number; maxFileBytes: number }, info?: SongInfo) {
  const { duration, sourceRate, maxDuration } = info ?? await readMetadata(file, limits);
  const mobileVocals = mode === 'mobile-vocals' || mode === 'spleeter';
  const rate = mode === 'spleeter' ? SPLEETER_SAMPLE_RATE : mobileVocals ? MOBILE_VOCAL_SAMPLE_RATE : mode ? 44100 : sourceRate;
  if (duration * rate * 2 * 4 > 1024 ** 3) throw new Error('This decoded file exceeds the audio memory budget. Choose a shorter recording.');
  const context = offlineContext(2, 1, rate);
  let buffer: AudioBuffer;
  try { buffer = await context.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new AudioDecodeUnavailable('Your browser could not decode this recording. Try an uncompressed WAV, MP3 or FLAC file.'); }
  if (!buffer.length || buffer.duration > maxDuration + 0.01 || buffer.numberOfChannels > 2) throw new Error('Decoded audio exceeds this device\'s duration or channel limits. Choose a shorter clip.');
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => {
    // Conversion and phone separation own these channels. No playback source references the decoded buffer.
    const channel = buffer.getChannelData(index);
    return mobileVocals || mode === 'convert-mp3' ? channel : channel.slice();
  });
  if (channels.length === 1 && !mobileVocals && mode !== 'convert-mp3') channels.push(channels[0].slice());
  return { channels, sampleRate: buffer.sampleRate, sourceRate, duration: buffer.duration };
}
