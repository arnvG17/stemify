import { normalizeYoutubeUrl } from '../helper/youtube-url.mjs';

const MAX_BYTES = 300 * 1024 * 1024;
const unavailable = 'YouTube import is temporarily unavailable. Try again shortly, or upload an audio file.';
const videoUnavailable = 'YouTube video download is temporarily unavailable. Try again shortly.';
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

// Only public YouTube CDN media addresses can reach the download proxy.
function mediaUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return;
    if (url.hostname.endsWith('.googlevideo.com')) return url;
  } catch { /* A malformed provider address is unavailable. */ }
}

function mediaType(target: URL | undefined, audio: boolean): string | undefined {
  if (!target || target.pathname !== '/videoplayback') return;
  const mime = target.searchParams.get('mime'), itag = target.searchParams.get('itag') || '';
  if (mime === 'video/mp4' && ['18', '22'].includes(itag)) return mime;
  if (audio && mime === 'audio/mp4' && ['139', '140', '141'].includes(itag)) return mime;
  if (audio && mime === 'audio/webm' && ['249', '250', '251'].includes(itag)) return mime;
}

async function downloadMedia(video: string, signal: AbortSignal, audio: boolean, supplied?: { mediaUrl: unknown; title: unknown }): Promise<Response> {
  const timed = AbortSignal.any([signal, AbortSignal.timeout(210_000)]);
  const failure = audio ? unavailable : videoUnavailable;
  let target: URL | undefined, title = audio ? 'YouTube audio' : 'YouTube video';
  if (supplied) {
    target = mediaUrl(supplied.mediaUrl);
    if (!mediaType(target, audio)) return json(400, 'Choose a compatible public media stream with audio.');
    if (typeof supplied.title === 'string') title = supplied.title.slice(0, 400);
  } else {
    const endpoint = new URL('https://prexzyapis.com/download/ytdlv8'); endpoint.searchParams.set('url', video);
    const resolved = await fetch(endpoint, { signal: timed, redirect: 'manual', headers: { Accept: 'application/json' } });
    if (!resolved.headers.get('Content-Type')?.includes('application/json')) { await resolved.body?.cancel(); return json(503, failure); }
    let body: { status?: boolean; retryAfter?: number; data?: { title?: unknown; downloads?: { type?: string; url?: unknown }[] } };
    try { body = JSON.parse(await readLimited(resolved.body, 128 * 1024)); } catch { return json(503, failure); }
    if (!resolved.ok || body?.status !== true) {
      const retry = Number(body?.retryAfter);
      return json(resolved.status === 429 ? 429 : 503, 'The video provider could not retrieve this YouTube video. Try again shortly, or try a different public video.', {}, Number.isFinite(retry) && retry > 0 ? { 'Retry-After': String(Math.ceil(Math.min(retry, 3600))) } : {});
    }
    const downloads = Array.isArray(body.data?.downloads) ? body.data.downloads : [];
    // Progressive MP4 formats contain H.264 video and AAC audio in one file.
    // Never substitute an adaptive video-only stream.
    const candidate = (audio ? downloads.find(item => item?.type === 'audio' && mediaType(mediaUrl(item.url), true)?.startsWith('audio/')) : undefined)
      ?? downloads.find(item => item?.type === 'video' && mediaType(mediaUrl(item.url), false) === 'video/mp4');
    target = mediaUrl(candidate?.url);
    if (typeof body.data?.title === 'string') title = body.data.title.slice(0, 400);
  }
  const type = mediaType(target, audio);
  if (!target || !type) return json(502, audio ? 'This video does not offer a compatible audio stream. Try a different video.' : 'This video is not available as an MP4 with audio. Try a different public video.');
  const duration = Number(target.searchParams.get('dur'));
  if (Number.isFinite(duration) && duration > 600.1) return json(422, 'Choose a finished public video up to 10 minutes.');
  let response: Response | undefined;
  for (let redirects = 0; redirects < 4; redirects++) {
    response = await fetch(target, { signal: timed, redirect: 'manual', headers: { Accept: type } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('Location'); await response.body?.cancel();
    target = location ? mediaUrl(new URL(location, target).href) : undefined;
    if (!target || mediaType(target, audio) !== type) return json(502, failure);
  }
  if (!response?.ok || !response.body || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== type) { await response?.body?.cancel(); return json(502, failure); }
  const size = response.headers.get('Content-Length'), length = size === null ? undefined : Number(size);
  if (length !== undefined && (!Number.isSafeInteger(length) || length <= 0 || length > MAX_BYTES)) { await response.body.cancel(); return json(413, 'The media exceeds the 300 MB download limit.'); }
  const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Audio-Title': encodeURIComponent(title) });
  if (duration > 0 && Number.isFinite(duration)) headers.set('X-Audio-Duration', String(duration));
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

function videoCorsOrigin(request: Request): string | undefined {
  if (!['/api/youtube/video', '/api/youtube/import'].includes(new URL(request.url).pathname)) return;
  const origin = request.headers.get('Origin');
  if (origin === 'https://stemify.arnv.in' || origin === 'https://stemify-audio.pages.dev') return origin;
}

const handler = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/phone/')) {
      const secret = (env as Env & { PHONE_PROXY_KEY?: string }).PHONE_PROXY_KEY;
      if (!secret || request.headers.get('Sec-Fetch-Site') !== 'same-origin' ||
          !['POST', 'GET'].includes(request.method)) return new Response(null, { status: 503 });
      const headers = new Headers({ 'X-Proxy-Key': secret });
      for (const key of ['Content-Type', 'Authorization']) {
        const value = request.headers.get(key);
        if (value) headers.set(key, value);
      }
      return fetch('https://stemify-phone.kriv.workers.dev' + url.pathname, {
        method: request.method, headers, body: request.body, redirect: 'manual',
      });
    }
    if (url.pathname !== '/api/youtube' && !url.pathname.startsWith('/api/youtube/')) {
      const asset = await env.ASSETS.fetch(request);
      if (!asset.headers.get('Content-Type')?.includes('text/html')) return asset;
      const headers = new Headers(asset.headers);
      headers.set('Cache-Control', 'no-store, max-age=0, must-revalidate');
      return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
    }
    const origin = request.headers.get('Origin');
    if (!videoCorsOrigin(request) && ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site')) return json(403, 'Open Stemify to download a YouTube video.');
    if (url.pathname === '/api/youtube/thumbnail') {
      try { return await thumbnail(request, url.searchParams.get('id')); }
      catch { return json(503, 'Video thumbnail unavailable.'); }
    }
    const videoDownload = url.pathname === '/api/youtube/video';
    if (url.pathname !== '/api/youtube/import' && !videoDownload) return json(404, 'Download endpoint not found.');
    if (request.method !== 'POST') return json(405, 'Use POST to download media.');
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json(415, 'Send a YouTube link as JSON.');
    try {
      let video: string, supplied: { mediaUrl: unknown; title: unknown } | undefined;
      try { const body = JSON.parse(await readLimited(request.body, 8192)); video = normalizeYoutubeUrl(body?.url); if (body.mediaUrl !== undefined) supplied = { mediaUrl: body.mediaUrl, title: body.title }; }
      catch (error) { return json(error instanceof RangeError ? 413 : 400, error instanceof SyntaxError ? 'Invalid import request.' : error instanceof Error ? error.message : 'Paste a YouTube video link.'); }
      const limit = await env.YOUTUBE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
      if (!limit.success) return json(429, 'Too many download attempts. Please wait a minute and try again.', {}, { 'Retry-After': '60' });
      return await downloadMedia(video, request.signal, !videoDownload, supplied);
    } catch (error) {
      if (request.signal.aborted) return new Response(null, { status: 499 });
      console.error(JSON.stringify({ event: 'youtube_import_failed', message: error instanceof Error ? error.message : String(error) }));
      return json(503, videoDownload ? videoUnavailable : unavailable);
    }
  },
} satisfies ExportedHandler<Env>;

export default {
  async fetch(request, env) {
    const origin = videoCorsOrigin(request);
    if (origin && request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '3600', Vary: 'Origin',
    } });
    const response = await handler.fetch(request, env);
    if (!origin) return response;
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Expose-Headers', 'X-Audio-Title, X-Audio-Bytes, X-Audio-Duration, Retry-After');
    headers.set('Vary', 'Origin');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
} satisfies ExportedHandler<Env>;
