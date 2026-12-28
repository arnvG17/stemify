import { isMobileDevice } from '../core/device';
import { resolveYoutubeVideo, validateYoutubeVideo } from './youtube-video';
import { AudioDecodeError, decode } from '../core/decode';
import { exportAudio } from '../export/download';
export { normalizeYoutubeUrl } from '../../helper/youtube-url.mjs';
export const YOUTUBE_API = '/api/youtube/import';
const MAX_BYTES = 300 * 1024 * 1024;
const unavailable = 'YouTube import is temporarily unavailable. Try again shortly, or upload an audio file.';

class RetrievalFailure extends Error {}

// A phone can reach the site while the Worker's provider lookup fails. In
// that case try the same public lookup as desktop, retaining the site's
// media validation, limits and credentials policy. Never retry rate limits,
// rejected links, cancellations or conversion errors.
async function getAudio(url: string, signal: AbortSignal, progress: (fraction?: number) => void, downloading: () => void, retrying?: (service: string) => void) {
  if (!isMobileDevice()) {
    const source = await resolveYoutubeVideo(url, signal, true);
    return retrieveYoutubeFile(url, 'mp3', signal, progress, downloading, source);
  }
  try { return await retrieveYoutubeFile(url, 'mp3', signal, progress, downloading); }
  catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof RetrievalFailure)) throw error;
    retrying?.('the browser lookup'); progress(undefined);
    const source = await resolveYoutubeVideo(url, signal, true);
    signal.throwIfAborted();
    return retrieveYoutubeFile(url, 'mp3', signal, progress, downloading, source, 'browser');
  }
}

export async function importYoutubeAudio(url: string, signal: AbortSignal, progress: (fraction: number | undefined) => void, downloading: () => void, converting?: () => void, retrying?: (service: string) => void): Promise<File> {
  const file = await getAudio(url, signal, progress, downloading, retrying);
  signal.throwIfAborted();
  if (file.type === 'audio/mpeg') return file;
  converting?.(); progress(undefined);
  const mobile = isMobileDevice();
  let decoded;
  try { decoded = await decode(file, mobile ? 'convert-mp3' : true); }
  catch (error) {
    signal.throwIfAborted();
    // Some phone decoders cannot open the progressive MP4 or WebM stream.
    // Only retry codec failures, never duration or size rejections.
    if (!mobile || !(error instanceof AudioDecodeError)) throw error;
    retrying?.('Samplecut'); progress(undefined);
    return retrieveYoutubeFile(url, 'mp3', signal, progress, downloading, undefined, 'conversion');
  }
  signal.throwIfAborted();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  await exportAudio({ id: 'youtube-audio', name: file.name, sampleRate: decoded.sampleRate, duration: decoded.duration,
    tracks: [{ name: 'Audio', channels: decoded.channels, peaks: new Float32Array() }],
    metrics: { elapsedMs: 0, inferenceMs: 0, loadMs: 0, engine: 'local MP3 encoder', segments: 1 } }, [1], 'mp3',
    { writable: new WritableStream({ write: chunk => { chunks.push(chunk as Uint8Array<ArrayBuffer>); }, abort: () => { chunks.length = 0; } }), finish() {} }, signal, progress);
  signal.throwIfAborted();
  return new File(chunks, file.name.replace(/\.(?:m4a|webm|mp4)$/i, '') + '.mp3', { type: 'audio/mpeg' });
}

export async function importYoutubeVideo(url: string, signal: AbortSignal, progress: (fraction: number | undefined) => void, downloading: () => void, checking?: () => void): Promise<File> {
  const source = await resolveYoutubeVideo(url, signal);
  const file = await retrieveYoutubeFile(url, 'mp4', signal, progress, downloading, source);
  signal.throwIfAborted(); checking?.(); progress(undefined);
  await validateYoutubeVideo(file);
  signal.throwIfAborted();
  return file;
}

async function retrieveYoutubeFile(url: string, format: 'mp3' | 'mp4', signal: AbortSignal, progress: (fraction: number | undefined) => void, downloading: () => void, source?: { mediaUrl: string; title: string }, retry?: 'browser' | 'conversion'): Promise<File> {
  const audio = format === 'mp3';
  const failure = audio ? unavailable : 'YouTube video download is temporarily unavailable. Try again shortly.';
  const customDomain = typeof location !== 'undefined' && ['stemify.arnv.in', 'stemify-audio.pages.dev'].includes(location.hostname);
  const path = audio ? YOUTUBE_API : '/api/youtube/video';
  const endpoint = customDomain && (!audio || source && !isMobileDevice()) ? 'https://stemify.kriv.workers.dev' + path : path;
  let response: Response;
  try {
    response = await fetch(endpoint, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, ...source, ...(retry === 'browser' ? { browserRetry: true } : retry === 'conversion' ? { conversionFailed: true } : {}) }), signal: AbortSignal.any([signal, AbortSignal.timeout(240_000)]) });
  } catch {
    if (signal.aborted) throw new DOMException('Import cancelled.', 'AbortError');
    throw new RetrievalFailure('Could not reach the YouTube download service. Check your connection and try again.');
  }
  if (!response.ok) {
    let message = failure;
    if (response.headers.get('Content-Type')?.includes('application/json')) {
      const body = await response.json().catch(() => ({}));
      if (typeof body.error === 'string' && response.status !== 401 && response.status !== 403) message = body.error;
    } else await response.body?.cancel();
    const retry = Number(response.headers.get('Retry-After'));
    if (Number.isFinite(retry) && retry > 0) message += ` Try again in ${Math.ceil(retry)} seconds.`;
    if ([500, 502, 503, 504].includes(response.status) && !retry && response.headers.get('X-Stemify-Retry') !== 'no')
      throw new RetrievalFailure(message);
    throw new Error(message);
  }
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() || '';
  const types = audio ? ['audio/mpeg', 'audio/mp4', 'audio/webm', 'video/mp4'] : ['video/mp4'];
  if (!response.body || !types.includes(type)) { await response.body?.cancel(); throw new RetrievalFailure(failure); }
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
  const checked = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      signal.throwIfAborted(); received += chunk.byteLength;
      if (received > MAX_BYTES || (total !== undefined && received > total)) throw new Error('The download exceeded its size limit.');
      const now = performance.now();
      if (now - lastProgress >= 100 || received === total) {
        progress(total === undefined ? undefined : received / total); lastProgress = now;
      }
      controller.enqueue(chunk);
    },
  }));
  const blob = await new Response(checked).blob().catch(error => {
    signal.throwIfAborted();
    if (error instanceof TypeError) throw new RetrievalFailure('The transfer was interrupted. Try the link again.');
    throw error;
  });
  signal.throwIfAborted();
  if (!received || (total !== undefined && received !== total)) throw new RetrievalFailure('The file transfer stopped early. Try the link again.');
  let title = audio ? 'YouTube audio' : 'YouTube video';
  try { title = decodeURIComponent(response.headers.get('X-Audio-Title') || '') || title; } catch { /* Keep the fallback if a provider sends a malformed title. */ }
  const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 160).trim() || 'YouTube download';
  const extension = type === 'audio/mp4' ? 'm4a' : type === 'audio/webm' ? 'webm' : type === 'video/mp4' ? 'mp4' : 'mp3';
  return new File([blob], `${name}.${extension}`, { type });
}
