import { resolveYoutubeVideo, validateYoutubeVideo, YoutubeLookupUnavailable } from './youtube-video';
import { AudioDecodeUnavailable, decode, offlineAudioContext } from '../core/decode';
import { exportAudio, needsSaveGesture } from '../export/download';
import { parseBlob } from 'music-metadata';
import { checkAbort, withAbortTimeout } from '../core/abort';
export { normalizeYoutubeUrl } from '../../helper/youtube-url.mjs';
export const YOUTUBE_API = '/api/youtube/import';
const MAX_BYTES = 300 * 1024 * 1024;
const unavailable = 'YouTube import is temporarily unavailable. Try again shortly, or upload an audio file.';
class TemporaryTransferError extends Error {
  constructor(message: string, readonly backupTried = false) { super(message); }
}

// The site can resolve a public link itself. This avoids a third-party lookup
// on Android and keeps the media transfer on the site's own origin.
async function getMedia(url: string, format: 'mp3' | 'mp4', signal: AbortSignal, progress: (value?: number) => void, downloading: () => void) {
  const mobile = needsSaveGesture();
  const android = mobile && /Android/i.test(navigator.userAgent);
  let source: Awaited<ReturnType<typeof resolveYoutubeVideo>> | undefined;
  if (!android) {
    try { source = await resolveYoutubeVideo(url, signal, format === 'mp3'); }
    catch (error) {
      checkAbort(signal);
      if (!(error instanceof YoutubeLookupUnavailable) || (!mobile && format === 'mp4')) throw error;
    }
  }
  try { return await retrieveYoutubeFile(url, format, signal, progress, downloading, source); }
  catch (error) {
    checkAbort(signal);
    if (!mobile || !(error instanceof TemporaryTransferError) || format !== 'mp4') throw error;
    progress(undefined);
    // MP4 has no hosted audio fallback. Try the other lookup path once.
    if (!source && !android) throw error;
    const alternate = android ? await resolveYoutubeVideo(url, signal) : undefined;
    return retrieveYoutubeFile(url, format, signal, progress, downloading, alternate);
  }
}

export async function importYoutubeAudio(url: string, signal: AbortSignal, progress: (fraction: number | undefined) => void, downloading: () => void, converting?: (hosted: boolean) => void): Promise<File> {
  const hostedMp3 = async () => {
    converting?.(true);
    progress(undefined);
    return retrieveYoutubeFile(url, 'mp3', signal, progress, downloading, undefined, true);
  };
  if (!offlineAudioContext() || typeof Worker === 'undefined' || typeof WritableStream === 'undefined') return hostedMp3();
  let file: File;
  try { file = await getMedia(url, 'mp3', signal, progress, downloading); }
  catch (error) {
    checkAbort(signal);
    if (!needsSaveGesture() || !(error instanceof TemporaryTransferError)) throw error;
    // A missing MP3 provider must not make a working browser lookup unusable.
    if (!error.backupTried) {
      try { return await hostedMp3(); }
      catch (backup) {
        checkAbort(signal);
        if (!(backup instanceof TemporaryTransferError)) throw backup;
      }
    }
    if (!/Android/i.test(navigator.userAgent)) throw error;
    const alternate = await resolveYoutubeVideo(url, signal, true);
    file = await retrieveYoutubeFile(url, 'mp3', signal, progress, downloading, alternate, false, true);
  }
  checkAbort(signal);
  if (file.type === 'audio/mpeg') return file;
  converting?.(false); progress(undefined);
  const decoded = await decode(file, needsSaveGesture() ? 'convert-mp3' : true).catch(error => {
    checkAbort(signal);
    if (!(error instanceof AudioDecodeUnavailable)) throw error;
    return undefined;
  });
  if (!decoded) return hostedMp3();
  checkAbort(signal);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  await exportAudio({ id: 'youtube-audio', name: file.name, sampleRate: decoded.sampleRate, duration: decoded.duration,
    tracks: [{ name: 'Audio', channels: decoded.channels, peaks: new Float32Array() }],
    metrics: { elapsedMs: 0, inferenceMs: 0, loadMs: 0, engine: 'local MP3 encoder', segments: 1 } }, [1], 'mp3',
    { writable: new WritableStream({ write: chunk => { chunks.push(chunk as Uint8Array<ArrayBuffer>); }, abort: () => { chunks.length = 0; } }), finish() {} }, signal, progress);
  checkAbort(signal);
  return new File(chunks, file.name.replace(/\.(?:m4a|webm|mp4)$/i, '') + '.mp3', { type: 'audio/mpeg' });
}

export async function importYoutubeVideo(url: string, signal: AbortSignal, progress: (fraction: number | undefined) => void, downloading: () => void, checking?: () => void): Promise<File> {
  const file = await getMedia(url, 'mp4', signal, progress, downloading);
  checkAbort(signal); checking?.(); progress(undefined);
  await validateYoutubeVideo(file);
  checkAbort(signal);
  return file;
}

async function retrieveYoutubeFile(url: string, format: 'mp3' | 'mp4', signal: AbortSignal, progress: (fraction: number | undefined) => void, downloading: () => void, source?: { mediaUrl: string; title: string }, hosted = false, browserRetry = false): Promise<File> {
  return withAbortTimeout(signal, 240_000, async timed => {
  const audio = format === 'mp3';
  const failure = audio ? unavailable : 'YouTube video download is temporarily unavailable. Try again shortly.';
  const customDomain = typeof location !== 'undefined' && ['stemify.arnv.in', 'stemify-audio.pages.dev'].includes(location.hostname);
  const path = audio ? YOUTUBE_API : '/api/youtube/video';
  const mobile = needsSaveGesture();
  const workerUrl = 'https://stemify.kriv.workers.dev' + path;
  const endpoint = customDomain && !mobile ? workerUrl : path;
  const request = { method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(hosted ? { url, encoding: 'mp3' } : { url, ...source, ...(browserRetry ? { browserRetry: true } : {}) }), signal: timed } satisfies RequestInit;
  let response: Response;
  try {
    response = await fetch(endpoint, request).catch(error => {
      // Switch between the Pages proxy and the Worker only on network failure.
      if ((!audio && !mobile) || !customDomain || timed.aborted) throw error;
      return fetch(mobile ? workerUrl : path, request);
    });
  } catch {
    if (signal.aborted) throw new DOMException('Import cancelled.', 'AbortError');
    throw new TemporaryTransferError('Could not reach the YouTube download service. Check your connection and try again.');
  }
  if (!response.ok) {
    let message = failure;
    if (response.headers.get('Content-Type')?.includes('application/json')) {
      const body = await response.json().catch(() => ({}));
      if (typeof body.error === 'string' && response.status !== 401 && response.status !== 403) message = body.error;
    } else await response.body?.cancel();
    const retry = Number(response.headers.get('Retry-After'));
    if (Number.isFinite(retry) && retry > 0) message += ` Try again in ${Math.ceil(retry)} seconds.`;
    if (response.status >= 500 && !response.headers.has('Retry-After') && response.headers.get('X-Stemify-Retry') !== 'no') {
      throw new TemporaryTransferError(message, response.headers.get('X-Stemify-Retry') === 'browser');
    }
    throw new Error(message);
  }
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() || '';
  const types = hosted ? ['audio/mpeg'] : audio ? ['audio/mpeg', 'audio/mp4', 'audio/webm', 'video/mp4'] : ['video/mp4'];
  if (response.status === 206 || !response.body || !types.includes(type)) { await response.body?.cancel(); throw new TemporaryTransferError(failure); }
  const durationHeader = response.headers.get('X-Audio-Duration');
  const duration = durationHeader === null ? undefined : Number(durationHeader);
  if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0 || duration > 600.1) || type === 'audio/mpeg' && duration === undefined) { await response.body.cancel(); throw new Error('Choose a finished public video up to 10 minutes.'); }
  const sizeHeader = response.headers.get('X-Audio-Bytes') ?? response.headers.get('Content-Length');
  const total = sizeHeader === null ? undefined : Number(sizeHeader);
  if (total !== undefined && (!Number.isSafeInteger(total) || total <= 0 || total > MAX_BYTES)) { await response.body.cancel(); throw new Error(`The ${format.toUpperCase()} exceeds the supported file size.`); }
  downloading();
  // Let the browser own the binary buffer instead of retaining one JS object
  // per network chunk alongside the completed file on memory-limited phones.
  let received = 0, lastProgress = 0;
  const inspect = (chunk: Uint8Array) => {
      checkAbort(timed); received += chunk.byteLength;
      if (received > MAX_BYTES || (total !== undefined && received > total)) throw new Error('The download exceeded its size limit.');
      const now = performance.now();
      if (now - lastProgress >= 100 || received === total) {
        progress(total === undefined ? undefined : received / total); lastProgress = now;
      }
  };
  let blob: Blob;
  try {
    if (typeof TransformStream !== 'undefined' && typeof response.body.pipeThrough === 'function') {
      const checked = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) { inspect(chunk); controller.enqueue(chunk); },
      }));
      blob = await new Response(checked).blob();
    } else {
      // Older mobile Safari supports fetch readers before TransformStream.
      const reader = response.body.getReader(), chunks: Uint8Array<ArrayBuffer>[] = [];
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          inspect(value); chunks.push(Uint8Array.from(value));
        }
        blob = new Blob(chunks);
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    }
  } catch (error) {
    checkAbort(signal);
    if (error instanceof TypeError || timed.aborted) throw new TemporaryTransferError('The transfer was interrupted. Try the link again.');
    throw error;
  }
  checkAbort(timed);
  if (!received || (total !== undefined && received !== total)) throw new TemporaryTransferError('The file transfer stopped early. Try the link again.');
  let title = audio ? 'YouTube audio' : 'YouTube video';
  try { title = decodeURIComponent(response.headers.get('X-Audio-Title') || '') || title; } catch { /* Keep the fallback if a provider sends a malformed title. */ }
  const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 160).trim() || 'YouTube download';
  const extension = type === 'audio/mp4' ? 'm4a' : type === 'audio/webm' ? 'webm' : type === 'video/mp4' ? 'mp4' : 'mp3';
  const file = new File([blob], `${name}.${extension}`, { type });
  if (mobile && type === 'audio/mpeg') {
    const metadata = await parseBlob(file, { skipCovers: true, duration: true }).catch(() => undefined);
    checkAbort(timed);
    const seconds = metadata?.format.duration;
    if (!seconds || seconds > 600.5 || !metadata?.format.codec?.includes('MPEG') ||
        (duration && Math.abs(seconds - duration) > 1.1)) {
      throw new Error('The MP3 was incomplete or invalid. Try the link again.');
    }
  }
  return file;
  });
}
