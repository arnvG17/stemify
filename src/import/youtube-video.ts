import { parseBlob } from 'music-metadata';

/** Check both tracks before offering a file as a video download. */
export async function validateYoutubeVideo(file: File): Promise<void> {
  let format;
  try { format = (await parseBlob(file, { skipCovers: true, skipPostHeaders: true })).format; }
  catch { throw new Error('The video transfer was incomplete or unsupported. Try the link again.'); }
  const hasVideo = format.trackInfo?.some(track => /^<avc[13]>$/.test(track.codecName || ''));
  if (!hasVideo || !format.numberOfChannels || !format.sampleRate) throw new Error('This file is missing video or audio. Try a different public video.');
  if (!format.duration || !Number.isFinite(format.duration)) throw new Error('The video has no reliable duration. Try a different public video.');
  // AAC encoder padding can extend a ten-minute source by a few samples.
  if (format.duration > 600.5) throw new Error('This video is longer than 10 minutes. Choose a shorter video.');
}

export async function resolveYoutubeVideo(url: string, signal: AbortSignal): Promise<{ mediaUrl: string; title: string }> {
  const endpoint = new URL('https://prexzyapis.com/download/ytdlv8'); endpoint.searchParams.set('url', url);
  let response: Response;
  try { response = await fetch(endpoint, { credentials: 'omit', mode: 'cors', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) }); }
  catch { signal.throwIfAborted(); throw new Error('Could not reach the video lookup service. Check your connection and try again.'); }
  if (!response.body || !response.headers.get('Content-Type')?.includes('application/json')) { await response.body?.cancel(); throw new Error('Video lookup is temporarily unavailable. Try again shortly.'); }
  const reader = response.body.getReader(), decoder = new TextDecoder(); let text = '', size = 0;
  try { while (true) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 128 * 1024) throw new Error('The video lookup response was invalid. Try again.'); text += decoder.decode(value, { stream: true }); } text += decoder.decode(); }
  finally { await reader.cancel().catch(() => {}); }
  let body: { status?: boolean; retryAfter?: number; data?: { title?: unknown; downloads?: { type?: string; url?: unknown }[] } };
  try { body = JSON.parse(text); } catch { throw new Error('Video lookup is temporarily unavailable. Try again shortly.'); }
  if (!response.ok || body?.status !== true) {
    const retry = Number(body?.retryAfter);
    throw new Error(response.status === 429 && Number.isFinite(retry) && retry > 0 ? 'The video service is busy. Try again in ' + Math.ceil(Math.min(retry, 3600)) + ' seconds.' : 'The video provider could not retrieve this video. Try again shortly, or choose a different public video.');
  }
  const downloads = Array.isArray(body.data?.downloads) ? body.data.downloads : [];
  for (const item of downloads) {
    if (item?.type !== 'video' || typeof item.url !== 'string') continue;
    try {
      const target = new URL(item.url);
      if (target.protocol === 'https:' && !target.username && !target.password && (!target.port || target.port === '443') && target.hostname.endsWith('.googlevideo.com') && target.searchParams.get('mime') === 'video/mp4' && ['18', '22'].includes(target.searchParams.get('itag') || '')) return { mediaUrl: target.href, title: typeof body.data?.title === 'string' ? body.data.title.slice(0, 400) : 'YouTube video' };
    } catch { /* Ignore malformed provider addresses. */ }
  }
  throw new Error('This video is not available as an MP4 with audio. Choose a different public video.');
}
