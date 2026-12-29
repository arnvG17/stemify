import { safeName, wavHeader } from './wav';
import type { AudioResult, ExportFormat } from '../core/types';

type SaveWindow = Window & { showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle> };
export interface DownloadTarget { writable: WritableStream<Uint8Array>; finish(): void; }
const urls = new Set<string>();
export function clearDownloadUrls() { for (const url of urls) URL.revokeObjectURL(url); urls.clear(); }
/** Async downloads can lose the original tap's user activation on phones. */
export function needsSaveGesture() {
  return typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
}
export function downloadSource(file: File) {
  const url = URL.createObjectURL(file); urls.add(url);
  const link = document.createElement('a'); link.href = url; link.download = file.name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => { URL.revokeObjectURL(url); urls.delete(url); }, 60_000);
}
export async function prepareDownload(name: string, format: ExportFormat, wavBytes: number, ready?: (file: File) => void): Promise<DownloadTarget> {
  const filename = `${name}.${format}`, mime = format === 'wav' ? 'audio/wav' : 'audio/mpeg';
  if (format === 'wav' && wavBytes > 512 * 1024 * 1024) {
    const picker = (window as SaveWindow).showSaveFilePicker;
    if (!picker) throw new Error('This WAV is too large for this browser’s download buffer. Choose MP3 or use desktop Chrome/Edge.');
    const file = await picker.call(window, { suggestedName: filename, types: [{ description: 'WAV audio', accept: { 'audio/wav': ['.wav'] } }] });
    return { writable: await file.createWritable(), finish() {} };
  }
  let chunks: Uint8Array<ArrayBuffer>[] = [], received = 0;
  return { writable: new WritableStream({
    write(chunk) { received += chunk.byteLength; if (received > 512 * 1024 * 1024) throw new Error('Download buffer limit reached. Choose MP3.'); chunks.push(chunk as Uint8Array<ArrayBuffer>); },
    abort() { chunks = []; },
  }), finish() {
    if (ready) {
      const file = new File(chunks, filename, { type: mime });
      chunks = [];
      ready(file);
      return;
    }
    const url = URL.createObjectURL(new Blob(chunks, { type: mime })); chunks = []; urls.add(url);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    setTimeout(() => { URL.revokeObjectURL(url); urls.delete(url); }, 60_000);
  } };
}
export const exportName = (name: string, label: string) => `${safeName(name)} - ${label}`;

export async function exportAudio(result: AudioResult, gains: number[], format: ExportFormat, target: DownloadTarget, signal: AbortSignal, onProgress: (fraction: number) => void) {
  const worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), { type: 'module' });
  let counter = 0, pending: ((error: Error) => void) | undefined;
  const abort = () => { worker.terminate(); pending?.(new DOMException('Download cancelled.', 'AbortError')); };
  signal.addEventListener('abort', abort, { once: true });
  const check = () => { if (signal.aborted) throw new DOMException('Download cancelled.', 'AbortError'); };
  const request = (command: object, transfer: Transferable[] = []) => new Promise<{ bytes: Uint8Array; peak: number }>((resolve, reject) => {
    check(); const id = ++counter; pending = reject;
    worker.onmessage = ({ data }) => { if (data.id === id) { pending = undefined; if (data.error) reject(new Error(data.error)); else resolve(data); } };
    worker.onerror = event => reject(new Error(event.message || 'Audio encoding failed.'));
    worker.postMessage({ ...command, id }, transfer);
  });
  const writer = target.writable.getWriter(), length = result.tracks[0].channels[0].length, block = 32768;
  const sendBlock = (type: 'peak' | 'encode', start: number, attenuation: number) => {
    const tracks = result.tracks.map(track => track.channels.map(channel => channel.slice(start, Math.min(length, start + block))));
    return request({ type, tracks, gains, attenuation }, tracks.flatMap(track => track.map(channel => channel.buffer)));
  };
  try {
    check(); await request({ type: 'init', format, sampleRate: result.sampleRate, channels: result.tracks[0].channels.length });
    let peak = 0;
    if (format === 'mp3') for (let offset = 0; offset < length; offset += block) {
      check(); peak = Math.max(peak, (await sendBlock('peak', offset, 1)).peak); onProgress(0.3 * Math.min(1, (offset + block) / length));
    }
    const attenuation = peak > 1 ? 0.999 / peak : 1;
    if (format === 'wav') await writer.write(wavHeader(length, result.tracks[0].channels.length, result.sampleRate));
    for (let offset = 0; offset < length; offset += block) {
      check(); const { bytes } = await sendBlock('encode', offset, attenuation); if (bytes.length) await writer.write(bytes);
      onProgress((format === 'mp3' ? 0.3 : 0) + (format === 'mp3' ? 0.7 : 1) * Math.min(1, (offset + block) / length));
    }
    const { bytes } = await request({ type: 'finish' }); if (bytes.length) await writer.write(bytes);
    check(); await writer.close(); check(); target.finish();
  } catch (error) { await writer.abort(error).catch(() => {}); throw error; }
  finally { pending = undefined; signal.removeEventListener('abort', abort); worker.terminate(); writer.releaseLock(); }
}
