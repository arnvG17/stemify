import { normalizeYoutubeUrl } from '../helper/youtube-url.mjs';

const MAX_BYTES = 300 * 1024 * 1024;
const provider = 'https://api.samplecut.app/v1/downloads';
const unavailable = 'YouTube import is temporarily unavailable. Try again shortly, or upload an audio file.';
const videoUnavailable = 'YouTube video download is temporarily unavailable. Try again shortly.';
interface ProviderError { error?: { code?: string; message?: string; retryable?: boolean } }
const json = (status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) => Response.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

async function readLimited(stream: ReadableStream<Uint8Array> | null, maximum: number): Promise<string> {
  if (!stream) return '';
  const reader = stream.getReader(), decoder = new TextDecoder(); let text = '', size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > maximum) throw new RangeError('Request is too large.');
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

async function downloadAudio(video: string, signal: AbortSignal): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(provider, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Client-Name': 'Stemify' },
      body: JSON.stringify({ url: video, format: 'mp3', response: 'file' }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(210_000)]), redirect: 'manual',
    });
    if (!response.ok) {
      let body: ProviderError = {};
      if (response.headers.get('Content-Type')?.includes('application/json')) {
        try { body = JSON.parse(await readLimited(response.body, 64 * 1024)) as ProviderError; } catch { /* Gateway failures may not be JSON. */ }
      } else await response.body?.cancel();
      const retryAfter = Number(response.headers.get('Retry-After'));
      if (body.error?.retryable === true && response.headers.has('Retry-After') && Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= 5 && attempt < 2) {
        await scheduler.wait(retryAfter * 1000, { signal }); continue;
      }
      const error = typeof body.error?.message === 'string' ? body.error.message.slice(0, 600) : unavailable;
      return json(response.status >= 400 && response.status <= 599 ? response.status : 502, error, { code: body.error?.code, retryable: body.error?.retryable === true }, Number.isFinite(retryAfter) && retryAfter > 0 ? { 'Retry-After': String(Math.ceil(retryAfter)) } : {});
    }
    if (!response.body || !response.headers.get('Content-Type')?.startsWith('audio/mpeg')) { await response.body?.cancel(); return json(502, unavailable); }
    const duration = Number(response.headers.get('X-Samplecut-Track-Duration-Sec'));
    if (!Number.isFinite(duration) || duration <= 0 || duration > 600.1) {
      await response.body.cancel();
      return json(422, duration > 600.1 ? 'This video is longer than 10 minutes. Choose a shorter video.' : 'The video has no reliable duration. Choose a finished, public video.');
    }
    const lengthHeader = response.headers.get('Content-Length'), length = lengthHeader === null ? undefined : Number(lengthHeader);
    if (length !== undefined && (!Number.isSafeInteger(length) || length <= 0 || length > MAX_BYTES)) { await response.body.cancel(); return json(413, 'The MP3 exceeds the supported file size.'); }
    const headers = new Headers({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Audio-Title': response.headers.get('X-Samplecut-Title') || 'YouTube%20audio', 'X-Audio-Duration': String(duration) });
    if (length !== undefined) headers.set('X-Audio-Bytes', String(length));
    let received = 0;
    const limited = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) { received += chunk.byteLength; if (received > MAX_BYTES || (length !== undefined && received > length)) throw new Error('Audio exceeded its size limit.'); controller.enqueue(chunk); },
      flush() { if (!received || (length !== undefined && received !== length)) throw new Error('Audio transfer stopped early.'); },
    });
    return new Response(response.body.pipeThrough(limited), { headers });
  }
  return json(503, unavailable);
}

// Media addresses come only from the documented provider, never from a caller.
// Keep the download proxy restricted to that provider and YouTube's media CDN.
function mediaUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return;
    if (url.hostname === 'freeapi.pro' || url.hostname.endsWith('.freeapi.pro') || url.hostname.endsWith('.googlevideo.com')) return url;
  } catch { /* A malformed provider address is unavailable. */ }
}

async function downloadVideo(video: string, signal: AbortSignal): Promise<Response> {
  const timed = AbortSignal.any([signal, AbortSignal.timeout(210_000)]);
  const endpoint = new URL('https://freeapi.pro/api/alldl'); endpoint.searchParams.set('url', video);
  const resolved = await fetch(endpoint, { signal: timed, redirect: 'manual', headers: { Accept: 'application/json' } });
  if (!resolved.headers.get('Content-Type')?.includes('application/json')) { await resolved.body?.cancel(); return json(503, videoUnavailable); }
  let body: { success?: boolean; mediaInfo?: { title?: unknown; videoUrl?: unknown } };
  try { body = JSON.parse(await readLimited(resolved.body, 128 * 1024)); } catch { return json(503, videoUnavailable); }
  if (!resolved.ok || body?.success !== true) return json(503, 'The video provider could not retrieve this YouTube video. Try again shortly, or try a different public video.');
  let target = mediaUrl(body.mediaInfo?.videoUrl);
  if (!target) return json(502, videoUnavailable);
  let response: Response | undefined;
  for (let redirect = 0; redirect < 4; redirect++) {
    response = await fetch(target, { signal: timed, redirect: 'manual', headers: { Accept: 'video/mp4' } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('Location'); await response.body?.cancel();
    target = location ? mediaUrl(new URL(location, target).href) : undefined;
    if (!target) return json(502, videoUnavailable);
  }
  if (!response?.ok || !response.body || !response.headers.get('Content-Type')?.startsWith('video/mp4')) { await response?.body?.cancel(); return json(502, videoUnavailable); }
  const size = response.headers.get('Content-Length'), length = size === null ? undefined : Number(size);
  if (length !== undefined && (!Number.isSafeInteger(length) || length <= 0 || length > MAX_BYTES)) { await response.body.cancel(); return json(413, 'The MP4 exceeds the 300 MB download limit.'); }
  const title = typeof body.mediaInfo?.title === 'string' ? body.mediaInfo.title.slice(0, 400) : 'YouTube video';
  const headers = new Headers({ 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Audio-Title': encodeURIComponent(title) });
  if (length !== undefined) headers.set('X-Audio-Bytes', String(length));
  let received = 0;
  const limited = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) { received += chunk.byteLength; if (received > MAX_BYTES || (length !== undefined && received > length)) throw new Error('Video exceeded its size limit.'); controller.enqueue(chunk); },
    flush() { if (!received || (length !== undefined && received !== length)) throw new Error('Video transfer stopped early.'); },
  });
  return new Response(response.body.pipeThrough(limited), { headers });
}

async function thumbnail(request: Request, id: string | null): Promise<Response> {
  if (request.method !== 'GET') return json(405, 'Use GET for a video thumbnail.');
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return json(400, 'Choose one YouTube video.');
  const response = await fetch(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, { redirect: 'manual', signal: AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]) });
  const length = Number(response.headers.get('Content-Length'));
  if (!response.ok || !response.body || !response.headers.get('Content-Type')?.startsWith('image/jpeg') || length > 2 * 1024 * 1024) { await response.body?.cancel(); return json(404, 'Video thumbnail unavailable.'); }
  let received = 0;
  const limited = new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, controller) {
    received += chunk.byteLength;
    if (received > 2 * 1024 * 1024) throw new Error('Thumbnail exceeded its size limit.');
    controller.enqueue(chunk);
  } });
  return new Response(response.body.pipeThrough(limited), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/youtube' && !url.pathname.startsWith('/api/youtube/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return json(403, 'Open Stemify to download a YouTube video.');
    if (url.pathname === '/api/youtube/thumbnail') {
      try { return await thumbnail(request, url.searchParams.get('id')); }
      catch { return json(503, 'Video thumbnail unavailable.'); }
    }
    const videoDownload = url.pathname === '/api/youtube/video';
    if (url.pathname !== '/api/youtube/import' && !videoDownload) return json(404, 'Download endpoint not found.');
    if (request.method !== 'POST') return json(405, 'Use POST to download media.');
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json(415, 'Send a YouTube link as JSON.');
    try {
      let video: string;
      try { const body = JSON.parse(await readLimited(request.body, 4096)); video = normalizeYoutubeUrl(body?.url); }
      catch (error) { return json(error instanceof RangeError ? 413 : 400, error instanceof SyntaxError ? 'Invalid import request.' : error instanceof Error ? error.message : 'Paste a YouTube video link.'); }
      const limit = await env.YOUTUBE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
      if (!limit.success) return json(429, 'Too many download attempts. Please wait a minute and try again.', {}, { 'Retry-After': '60' });
      return await (videoDownload ? downloadVideo(video, request.signal) : downloadAudio(video, request.signal));
    } catch (error) {
      if (request.signal.aborted) return new Response(null, { status: 499 });
      console.error(JSON.stringify({ event: 'youtube_import_failed', message: error instanceof Error ? error.message : String(error) }));
      return json(503, videoDownload ? videoUnavailable : unavailable);
    }
  },
} satisfies ExportedHandler<Env>;
