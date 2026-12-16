import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { transpileModule, ScriptTarget, ModuleKind } from 'typescript';
import { Miniflare } from 'miniflare';

describe('hosted audio API through the Workers runtime', () => {
  let runtime, replies, requests, address = 0;
  const audio = () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'audio/mpeg', 'X-Samplecut-Title': 'Public%20test%20audio', 'X-Samplecut-Track-Duration-Sec': '19', 'Content-Length': '4' } });
  const request = (options = {}) => runtime.dispatchFetch('https://stemify.example/api/youtube/import', { method: 'POST', body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw?t=1' }), ...options, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${address}`, ...options.headers } });
  beforeAll(async () => {
    const source = await readFile('server/worker.ts', 'utf8');
    const script = transpileModule(source, { compilerOptions: { target: ScriptTarget.ES2022, module: ModuleKind.ESNext } }).outputText;
    runtime = new Miniflare({ enableDevRegistry: false, telemetry: { enabled: false }, workers: [{
      config: {
        name: 'youtube-test', compatibilityDate: '2026-12-15',
        env: { YOUTUBE_LIMIT: { type: 'rate-limit', namespace: '1001', simple: { limit: 6, period: 60 } } },
        manifest: { mainModule: 'server/worker.js', modules: {
          'server/worker.js': { type: 'esm', contents: script },
          'helper/youtube-url.mjs': { type: 'esm', contents: await readFile('helper/youtube-url.mjs', 'utf8') },
        } },
      },
      dev: { outboundService: { type: 'fetcher', handler: async incoming => {
        requests.push({ url: incoming.url, headers: Object.fromEntries(incoming.headers), body: incoming.method === 'POST' ? await incoming.json() : undefined });
        return replies.shift() || audio();
      } } },
    }] });
    await runtime.ready;
  }, 30_000);
  beforeEach(() => { replies = []; requests = []; address++; });
  afterAll(async () => { await runtime?.dispose(); });

  it('streams the provider MP3 and forwards only the normalized public URL', async () => {
    const response = await request({ headers: { Authorization: 'Bearer private-app-value', Cookie: 'private-cookie' } });
    expect(response.status).toBe(200);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4]);
    expect(response.headers.get('X-Audio-Title')).toBe('Public%20test%20audio');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://api.samplecut.app/v1/downloads');
    expect(requests[0].body).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', format: 'mp3', response: 'file' });
    expect(requests[0].headers['x-client-name']).toBe('Stemify');
    expect(requests[0].headers.authorization).toBeUndefined();
    expect(requests[0].headers.cookie).toBeUndefined();
  });
  it('rejects cross-site calls, unsupported links and oversized bodies before calling the provider', async () => {
    expect((await request({ headers: { Origin: 'https://untrusted.example' } })).status).toBe(403);
    expect((await request({ body: JSON.stringify({ url: 'https://untrusted.example' }) })).status).toBe(400);
    expect((await request({ body: 'x'.repeat(4097) })).status).toBe(413);
    expect((await request({ body: 'null' })).status).toBe(400);
    expect(requests).toHaveLength(0);
  });
  it('retries only explicit retryable provider errors after a short Retry-After', async () => {
    replies.push(Response.json({ error: { code: 'busy', message: 'Try later.', retryable: true } }, { status: 503, headers: { 'Retry-After': '0' } }));
    expect((await request()).status).toBe(200);
    expect(requests).toHaveLength(2);
  });
  it('surfaces unavailable videos and long rate-limit waits without extra requests', async () => {
    replies.push(Response.json({ error: { code: 'extract_failed', message: 'This video is not publicly available.', retryable: false } }, { status: 422 }));
    expect((await (await request()).json()).error).toBe('This video is not publicly available.');
    replies.push(Response.json({ error: { code: 'rate_limited', message: 'Please wait.', retryable: true } }, { status: 429, headers: { 'Retry-After': '600' } }));
    const limited = await request();
    expect(limited.status).toBe(429); expect(limited.headers.get('Retry-After')).toBe('600');
    expect(requests).toHaveLength(2);
  });
  it('rejects overlong audio and malformed provider responses', async () => {
    replies.push(new Response('audio', { headers: { 'Content-Type': 'audio/mpeg', 'X-Samplecut-Track-Duration-Sec': '601' } }));
    expect((await request()).status).toBe(422);
    replies.push(new Response('<html>gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }));
    expect((await (await request()).json()).error).toContain('temporarily unavailable');
  });
  it('accepts complete audio just under and exactly at ten minutes without trimming', async () => {
    for (const duration of ['599.9', '600']) {
      replies.push(new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'audio/mpeg', 'X-Samplecut-Track-Duration-Sec': duration } }));
      const response = await request(); expect(response.status).toBe(200);
      expect(response.headers.get('X-Audio-Duration')).toBe(duration);
      expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4]);
      expect(requests.at(-1).body).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', format: 'mp3', response: 'file' });
    }
  });
  it('caps repeated retries at three attempts', async () => {
    for (let i = 0; i < 3; i++) replies.push(Response.json({ error: { code: 'busy', message: 'Please try later.', retryable: true } }, { status: 503, headers: { 'Retry-After': '0' } }));
    expect((await request()).status).toBe(503); expect(requests).toHaveLength(3);
  });
  const videoRequest = () => runtime.dispatchFetch('https://stemify.example/api/youtube/video', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${address}` }, body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw?t=1' }) });
  const videoInfo = (videoUrl = 'https://rr1.example.googlevideo.com/videoplayback?token=media') => Response.json({ success: true, mediaInfo: { title: 'Public test video', videoUrl } });
  it('resolves and streams an MP4 without forwarding visitor headers to either upstream', async () => {
    replies.push(videoInfo(), new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' } }));
    const response = await videoRequest();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('video/mp4');
    expect(response.headers.get('X-Audio-Title')).toBe('Public%20test%20video');
    expect(response.headers.get('X-Audio-Bytes')).toBe('4');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4]);
    expect(requests).toHaveLength(2);
    expect(new URL(requests[0].url).origin).toBe('https://freeapi.pro');
    expect(new URL(requests[0].url).searchParams.get('url')).toBe('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    expect(requests[1].url).toBe('https://rr1.example.googlevideo.com/videoplayback?token=media');
    for (const incoming of requests) { expect(incoming.headers.cookie).toBeUndefined(); expect(incoming.headers.authorization).toBeUndefined(); }
  });
  it('rejects private, insecure and unapproved provider URLs before fetching them', async () => {
    for (const url of ['http://rr1.example.googlevideo.com/video', 'https://127.0.0.1/video', 'https://untrusted.example/video', 'https://freeapi.pro.evil.example/video', 'https://user:pass@freeapi.pro/video', 'https://freeapi.pro:444/video']) {
      replies.push(videoInfo(url));
      expect((await videoRequest()).status).toBe(502);
    }
    expect(requests).toHaveLength(6);
  });
  it('checks redirected video addresses and refuses a redirected private destination', async () => {
    replies.push(videoInfo(), new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/private' } }));
    expect((await videoRequest()).status).toBe(502);
    expect(requests).toHaveLength(2);
  });
  it('surfaces provider failures without downloading a fake MP4', async () => {
    replies.push(Response.json({ success: false, error: 'YouTube API returned invalid response' }, { status: 500 }));
    const response = await videoRequest();
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('could not retrieve');
    expect(requests).toHaveLength(1);
  });
  it('refuses oversized MP4 files and nonvideo responses', async () => {
    replies.push(videoInfo(), new Response('video', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(301 * 1024 * 1024) } }));
    expect((await videoRequest()).status).toBe(413);
    replies.push(videoInfo(), new Response('<html>error</html>', { headers: { 'Content-Type': 'text/html' } }));
    expect((await videoRequest()).status).toBe(502);
  });
  it('serves a bounded same-origin JPEG from a fixed YouTube thumbnail address', async () => {
    const jpeg = await readFile('tests/fixtures/thumbnail.jpg');
    replies.push(new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } }));
    const response = await runtime.dispatchFetch('https://stemify.example/api/youtube/thumbnail?id=jNQXAC9IVRw');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/jpeg');
    expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(jpeg));
    expect(requests[0].url).toBe('https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg');
    expect(requests[0].headers.cookie).toBeUndefined();
  });
  it('rejects invalid thumbnail identifiers without calling an upstream URL', async () => {
    expect((await runtime.dispatchFetch('https://stemify.example/api/youtube/thumbnail?id=../private')).status).toBe(400);
    expect((await runtime.dispatchFetch('https://stemify.example/api/youtube/thumbnail?id=https://untrusted.example')).status).toBe(400);
    expect(requests).toHaveLength(0);
  });
});
