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
  let targets: URL[] = [], title = audio ? 'YouTube audio' : 'YouTube video';
  if (supplied) {
    const target = mediaUrl(supplied.mediaUrl);
    if (!target || !mediaType(target, audio)) return json(400, 'Choose a compatible public media stream with audio.');
    targets = [target];
    if (typeof supplied.title === 'string') title = supplied.title.slice(0, 400);
  } else {
    const endpoint = new URL('https://prexzyapis.com/download/ytdlv8'); endpoint.searchParams.set('url', video);
    const resolved = await fetch(endpoint, { signal: audio ? AbortSignal.any([timed, AbortSignal.timeout(25_000)]) : timed, redirect: 'manual', headers: { Accept: 'application/json' } });
    if (resolved.status !== 429 && !resolved.ok && resolved.headers.has('Retry-After')) {
      await resolved.body?.cancel();
      return json(503, failure, {}, { 'Retry-After': resolved.headers.get('Retry-After') || '60' });
    }
    if (resolved.status >= 400 && resolved.status < 500 && resolved.status !== 429) {
      await resolved.body?.cancel();
      return json(503, 'The provider declined this request. Try a different public video.', {}, { 'X-Stemify-Retry': 'no' });
    }
    if (resolved.status === 429 && !resolved.headers.get('Content-Type')?.includes('application/json')) {
      await resolved.body?.cancel();
      return json(429, 'The video provider is busy.', {}, { 'Retry-After': resolved.headers.get('Retry-After') || '60' });
    }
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
    const choices = new Map<string, URL>();
    for (const item of downloads) {
      const url = mediaUrl(item?.url), type = mediaType(url, audio);
      if (!url || !type || (type.startsWith('audio/') ? item.type !== 'audio' : item.type !== 'video')) continue;
      const tag = url.searchParams.get('itag')!;
      if (!choices.has(tag)) choices.set(tag, url);
    }
    // Prioritize compact AAC, then Opus. Keep a combined MP4 as a last
    // resort if a listed audio-only format is temporarily missing.
    const order = audio ? ['140', '141', '139', '251', '250', '249', '18', '22'] : ['18', '22'];
    targets = order.flatMap(tag => choices.get(tag) ?? []);
    if (targets.length > 3) targets = [targets[0], targets[1], targets.find(url => mediaType(url, false)) ?? targets[2]];
    targets = [...new Set(targets)];
    if (typeof body.data?.title === 'string') title = body.data.title.slice(0, 400);
  }
  if (!targets.length) return json(502, audio ? 'This video does not offer a compatible audio stream. Try a different video.' : 'This video is not available as an MP4 with audio. Try a different public video.');
  for (const target of targets) {
    try {
      const result = await streamMedia(target, audio, title, timed);
      if (result) return result;
    } catch (error) {
      if (timed.aborted || target === targets.at(-1)) throw error;
    }
  }
  return json(502, failure);
}

async function streamMedia(target: URL, audio: boolean, title: string, timed: AbortSignal) {
  const type = mediaType(target, audio)!;
  const failure = audio ? unavailable : videoUnavailable;
  const duration = Number(target.searchParams.get('dur'));
  if (Number.isFinite(duration) && duration > 600.1) return json(422, 'Choose a finished public video up to 10 minutes.');
  let response: Response | undefined;
  for (let redirects = 0; redirects < 4; redirects++) {
    response = await fetch(target, { signal: timed, redirect: 'manual', headers: { Accept: type } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('Location'); await response.body?.cancel();
    const next = location ? mediaUrl(new URL(location, target).href) : undefined;
    if (!next || mediaType(next, audio) !== type) return json(502, failure, {}, { 'X-Stemify-Retry': 'no' });
    target = next;
  }
  if (response?.status === 429 || (response && !response.ok && response.headers.has('Retry-After'))) {
    await response.body?.cancel();
    return json(429, 'The video service is busy.', {}, { 'Retry-After': response.headers.get('Retry-After') || '60' });
  }
  if (response?.status === 401 || response?.status === 403) {
    await response.body?.cancel();
    return json(502, 'The video host declined this download. Try a different public video.', {}, { 'X-Stemify-Retry': 'no' });
  }
  if (response?.status !== 200 || !response.body || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== type) {
    await response?.body?.cancel();
    return;
  }
  return streamChecked(response, type, duration, encodeURIComponent(title));
}

async function streamChecked(response: Response, type: string, duration: number, encodedTitle: string) {
  if (!response.body) return json(502, unavailable);
  const size = response.headers.get('Content-Length'), length = size === null ? undefined : Number(size);
  if (length !== undefined && (!Number.isSafeInteger(length) || length <= 0 || length > MAX_BYTES)) { await response.body.cancel(); return json(413, 'The media exceeds the 300 MB download limit.'); }
  const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Audio-Title': encodedTitle });
  if (duration > 0 && Number.isFinite(duration)) headers.set('X-Audio-Duration', String(duration));
  if (length !== undefined) headers.set('X-Audio-Bytes', String(length));
  let received = 0;
  const limited = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) { received += chunk.byteLength; if (received > MAX_BYTES || (length !== undefined && received > length)) throw new Error('Video exceeded its size limit.'); controller.enqueue(chunk); },
    flush() { if (!received || (length !== undefined && received !== length)) throw new Error('Video transfer stopped early.'); },
  });
  return new Response(response.body.pipeThrough(limited), { headers });
}

// Only pass the normalized public video link. Never send a media URL,
// cookies, user credentials or the app's local recording to Samplecut.
async function samplecut(video: string, signal: AbortSignal, secret?: string): Promise<Response | undefined> {
  const response = await fetch('https://api.samplecut.app/v1/downloads', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(210_000)]),
    headers: { 'Content-Type': 'application/json', 'X-Client-Name': 'Stemify', Accept: 'audio/mpeg', ...(secret ? { Authorization: 'Bearer ' + secret } : {}) },
    body: JSON.stringify({ url: video, format: 'mp3', response: 'file' }),
  });
  if (response.status === 429 || (!response.ok && response.headers.has('Retry-After'))) {
    await response.body?.cancel();
    return json(429, 'The MP3 service is busy.', {}, { 'Retry-After': response.headers.get('Retry-After') || '60' });
  }
  if (response.status !== 200 || !response.body || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'audio/mpeg') {
    await response.body?.cancel();
    return;
  }
  const duration = Number(response.headers.get('X-Samplecut-Track-Duration-Sec'));
  if (!Number.isFinite(duration) || duration <= 0 || duration > 600.1) {
    await response.body.cancel();
    return json(422, 'Choose a finished public video up to 10 minutes.');
  }
  return streamChecked(response, 'audio/mpeg', duration, response.headers.get('X-Samplecut-Title')?.slice(0, 1200) || 'YouTube%20audio');
}

async function importAudio(video: string, signal: AbortSignal, supplied: { mediaUrl: unknown; title: unknown } | undefined, secret?: string) {
  let primary: Response;
  try { primary = await downloadMedia(video, signal, true, supplied); }
  catch (error) {
    if (signal.aborted) throw error;
    primary = json(503, unavailable);
  }
  if (!secret || primary.status < 500 || primary.headers.has('Retry-After') || primary.headers.get('X-Stemify-Retry') === 'no') return primary;
  // Try once per import, before any bytes have been sent to the browser.
  // The browser can still try its own lookup if the backup is unavailable.
  try {
    const backup = await samplecut(video, signal, secret);
    if (backup) { await primary.body?.cancel(); return backup; }
  } catch (error) { if (signal.aborted) throw error; }
  primary.headers.set('X-Stemify-Retry', 'browser');
  return primary;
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
      let browserRetry = false, conversionFailed = false, hosted = false;
      let video: string, supplied: { mediaUrl: unknown; title: unknown } | undefined;
      try {
        const body = JSON.parse(await readLimited(request.body, 8192));
        video = normalizeYoutubeUrl(body?.url);
        if (body.mediaUrl !== undefined) supplied = { mediaUrl: body.mediaUrl, title: body.title };
        browserRetry = body.browserRetry === true;
        conversionFailed = body.conversionFailed === true;
        hosted = body.encoding === 'mp3';
      }
      catch (error) { return json(error instanceof RangeError ? 413 : 400, error instanceof SyntaxError ? 'Invalid import request.' : error instanceof Error ? error.message : 'Paste a YouTube video link.'); }
      const limit = await env.YOUTUBE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
      if (!limit.success) return json(429, 'Too many download attempts. Please wait a minute and try again.', {}, { 'Retry-After': '60' });
      if (videoDownload) return await downloadMedia(video, request.signal, false, supplied);
      const backupKey = (env as Env & { SAMPLECUT_API_KEY?: string }).SAMPLECUT_API_KEY;
      if ((conversionFailed || hosted) && !supplied) {
        if (backupKey || hosted) {
          const backup = await samplecut(video, request.signal, backupKey);
          if (backup) return backup;
        }
        return json(503, 'This device could not convert the video and the backup MP3 is unavailable. Try again later.');
      }
      return await importAudio(video, request.signal, supplied, browserRetry ? undefined : backupKey);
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
    headers.set('Access-Control-Expose-Headers', 'X-Audio-Title, X-Audio-Bytes, X-Audio-Duration, Retry-After, X-Stemify-Retry');
    headers.set('Vary', 'Origin');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
} satisfies ExportedHandler<Env>;
