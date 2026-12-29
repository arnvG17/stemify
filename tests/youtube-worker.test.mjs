import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { transpileModule, ScriptTarget, ModuleKind } from 'typescript';
import { Miniflare } from 'miniflare';

describe('hosted audio API through the Workers runtime', () => {
  let runtime, replies, requests, address = 0;
  const audioUrl = 'https://video.example.googlevideo.com/videoplayback?mime=audio%2Fmp4&itag=140&dur=19';
  const audio = () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'audio/mp4', 'Content-Length': '4' } });
  const lookup = (url = audioUrl) => Response.json({ status: true, data: { title: 'Public test audio', downloads: [{ type: 'audio', url }] } });
  const request = (options = {}) => runtime.dispatchFetch('https://stemify.example/api/youtube/import', { method: 'POST', body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw?t=1' }), ...options, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${address}`, ...options.headers } });
  beforeAll(async () => {
    const source = await readFile('server/worker.ts', 'utf8');
    const script = transpileModule(source, { compilerOptions: { target: ScriptTarget.ES2022, module: ModuleKind.ESNext } }).outputText;
    runtime = new Miniflare({ enableDevRegistry: false, telemetry: { enabled: false }, workers: [{
      config: {
        name: 'youtube-test', compatibilityDate: '2026-12-15',
        // Workerd's managed rate-limit binding is not available in all local
        // test environments. Keep the production binding unchanged and inject
        // a deterministic limiter into this handler test only.
        manifest: { mainModule: 'server/test-entry.js', modules: {
          'server/test-entry.js': { type: 'esm', contents: `import worker from './worker.js'; export default { fetch(request) { return worker.fetch(request, { SAMPLECUT_API_KEY: request.headers.has('X-Test-Samplecut') ? 'fixture-secret' : undefined, YOUTUBE_LIMIT: { limit: async ({key}) => ({success: key !== '203.0.113.255'}) }, ASSETS: { fetch: async (req) => new URL(req.url).pathname === '/' ? new Response('<html>new build</html>', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Embedder-Policy': 'require-corp' } }) : new Response('video', { headers: { 'Content-Type': 'video/webm', 'Cache-Control': 'public, max-age=86400' } }) } }); } };` },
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

  it('serves fresh document HTML but preserves video asset caching', async () => {
    const html = await runtime.dispatchFetch('https://stemify.example/');
    expect(await html.text()).toBe('<html>new build</html>');
    expect(html.headers.get('Cache-Control')).toContain('no-store');
    expect(html.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    const video = await runtime.dispatchFetch('https://stemify.example/assets/stem-walkthrough.webm');
    expect(video.headers.get('Cache-Control')).toBe('public, max-age=86400');
  });
  it('streams permitted audio-only media from the keyless lookup without forwarding visitor credentials', async () => {
    replies.push(lookup(), audio());
    const response = await request({ headers: { Authorization: 'Bearer private-app-value', Cookie: 'private-cookie' } });
    expect(response.status).toBe(200);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4]);
    expect(response.headers.get('Content-Type')).toBe('audio/mp4');
    expect(response.headers.get('X-Audio-Title')).toBe('Public%20test%20audio');
    expect(response.headers.get('X-Audio-Duration')).toBe('19');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(requests).toHaveLength(2);
    expect(new URL(requests[0].url).pathname).toBe('/download/ytdlv8');
    expect(new URL(requests[0].url).searchParams.get('url')).toBe('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    expect(requests[1].url).toBe(audioUrl);
    for (const incoming of requests) { expect(incoming.headers.authorization).toBeUndefined(); expect(incoming.headers.cookie).toBeUndefined(); }
  });
  it('switches to Samplecut only when the primary is down and never forwards user credentials', async () => {
    const headers = { 'X-Test-Samplecut': '1', Cookie: 'private', Authorization: 'Bearer user' };
    replies.push(new Response('down', { status: 503 }), new Response(new Uint8Array([1, 2, 3]), { headers: {
      'Content-Type': 'audio/mpeg', 'X-Samplecut-Track-Duration-Sec': '42', 'X-Samplecut-Title': 'Test%20MP3',
    } }));
    const response = await request({ headers });
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Audio-Duration')).toBe('42');
    expect(response.headers.get('X-Audio-Title')).toBe('Test%20MP3');
    expect(response.headers.get('Content-Type')).toBe('audio/mpeg');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ url: 'https://api.samplecut.app/v1/downloads',
      body: { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', format: 'mp3', response: 'file' } });
    expect(requests[1].headers.authorization).toBe('Bearer fixture-secret');
    expect(requests[1].headers.cookie).toBeUndefined();
    expect(requests[0].headers.authorization).toBeUndefined();
    replies.push(lookup(), audio());
    await (await request({ headers })).arrayBuffer();
    expect(requests).toHaveLength(4);
  });
  it('does not use Samplecut for restrictions, rate limits, or a browser retry', async () => {
    const headers = { 'X-Test-Samplecut': '1' };
    replies.push(new Response('busy', { status: 429 }), new Response('denied', { status: 403 }), new Response('down', { status: 503 }));
    expect((await request({ headers })).status).toBe(429);
    expect((await request({ headers })).status).toBe(503);
    expect((await request({ headers, body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw', mediaUrl: audioUrl, browserRetry: true }) })).status).toBe(502);
    expect(requests).toHaveLength(3);
  });
  it('handles a failed backup without exposing its credentials or accepting unverified MP3s', async () => {
    const headers = { 'X-Test-Samplecut': '1' };
    replies.push(new Response('down', { status: 503 }), Response.json({ error: 'fixture-secret' }, { status: 401 }),
      new Response('down', { status: 503 }), new Response('fake', { headers: { 'Content-Type': 'audio/mpeg' } }));
    expect(await (await request({ headers })).text()).not.toContain('fixture-secret');
    expect((await request({ headers })).status).toBe(422);
    expect(requests).toHaveLength(4);
  });
  it('recovers from a phone decoder failure with a full Samplecut MP3', async () => {
    replies.push(new Response('fixture', { headers: { 'Content-Type': 'audio/mpeg', 'X-Samplecut-Track-Duration-Sec': '19' } }));
    const response = await request({ headers: { 'X-Test-Samplecut': '1' }, body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw', conversionFailed: true }) });
    expect(response.status).toBe(200);
    expect(requests.map(r => r.url)).toEqual(['https://api.samplecut.app/v1/downloads']);
  });
  it('accepts an explicit mobile MP3 retry without client credentials and honors provider backoff', async () => {
    const body = JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw', encoding: 'mp3' });
    replies.push(new Response('fixture', { headers: { 'Content-Type': 'audio/mpeg', 'X-Samplecut-Track-Duration-Sec': '19' } }),
      new Response('busy', { status: 429, headers: { 'Retry-After': '38' } }));
    const file = await request({ body });
    expect(file.status).toBe(200);
    expect(await file.text()).toBe('fixture');
    expect(requests[0].headers.authorization).toBeUndefined();
    const busy = await request({ body });
    expect(busy.status).toBe(429);
    expect(busy.headers.get('Retry-After')).toBe('38');
    expect(requests).toHaveLength(2);
  });
  it('tries an alternate valid audio format when the first is unavailable', async () => {
    replies.push(Response.json({ status: true, data: { downloads: [
      { type: 'audio', url: audioUrl }, { type: 'audio', url: audioUrl.replace('140', '139') },
    ] } }), new Response('missing', { status: 404 }), audio());
    expect((await request()).status).toBe(200);
    expect(requests).toHaveLength(3);
  });
  it('streams the validated browser-resolved audio source directly', async () => {
    replies.push(audio());
    const response = await request({ body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw', mediaUrl: audioUrl, title: 'Direct source' }) });
    expect(response.status).toBe(200); expect(response.headers.get('X-Audio-Title')).toBe('Direct%20source');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(requests.map(r => r.url)).toEqual([audioUrl]);
  });
  it('accepts audio in a progressive MP4 if audio-only media is unavailable', async () => {
    const url = 'https://video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18&dur=2';
    replies.push(Response.json({ status: true, data: { downloads: [{ type: 'video', url }] } }), new Response(new Uint8Array([1,2,3]), { headers: { 'Content-Type': 'video/mp4' } }));
    const response = await request(); expect(response.status).toBe(200); expect(response.headers.get('Content-Type')).toBe('video/mp4');
    await response.arrayBuffer(); expect(requests).toHaveLength(2);
  });
  it('rejects cross-site calls, unsupported links and oversized bodies before calling the provider', async () => {
    expect((await request({ headers: { Origin: 'https://untrusted.example' } })).status).toBe(403);
    expect((await request({ body: JSON.stringify({ url: 'https://untrusted.example' }) })).status).toBe(400);
    expect((await request({ body: 'x'.repeat(8193) })).status).toBe(413);
    expect((await request({ body: 'null' })).status).toBe(400);
    expect((await request({ body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw', mediaUrl: 'https://localhost/private' }) })).status).toBe(400);
    expect(requests).toHaveLength(0);
  });
  it('enforces the configured limiter before any upstream request', async () => {
    const response = await request({ headers: { 'CF-Connecting-IP': '203.0.113.255' } });
    expect(response.status).toBe(429); expect(response.headers.get('Retry-After')).toBe('60'); expect(requests).toHaveLength(0);
  });
  it('honors the upstream availability and does not request an API key or download restricted media', async () => {
    replies.push(Response.json({ status: false, retryAfter: 600 }, { status: 429 }));
    const response = await request(); expect(response.status).toBe(429); expect(response.headers.get('Retry-After')).toBe('600');
    replies.push(Response.json({ status: false, error: 'API key required' }, { status: 401 }));
    const unauthorized = await request(); expect(unauthorized.status).toBe(503); expect((await unauthorized.json()).error).not.toContain('API key');
    expect(requests).toHaveLength(2);
  });
  it('rejects overlong audio and nonmedia responses', async () => {
    replies.push(lookup(audioUrl.replace('dur=19','dur=601')));
    expect((await request()).status).toBe(422);
    replies.push(lookup(), new Response('<html>gateway</html>', { headers: { 'Content-Type': 'text/html' } }));
    expect((await request()).status).toBe(502);
  });
  it('accepts complete audio just under and exactly at ten minutes without trimming', async () => {
    for (const duration of ['599.9', '600']) {
      replies.push(lookup(audioUrl.replace('dur=19', 'dur=' + duration)), audio());
      const response = await request(); expect(response.status).toBe(200);
      expect(response.headers.get('X-Audio-Duration')).toBe(duration);
      expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1,2,3,4]);
    }
  });
  const videoRequest = (source = {}) => runtime.dispatchFetch('https://stemify.example/api/youtube/video', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${address}` }, body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw?t=1', ...source }) });
  const videoInfo = (videoUrl = 'https://rr1.example.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18') => Response.json({ status: true, data: { title: 'Public test video', downloads: [{ type: 'video', url: videoUrl }] } });
  it('resolves and streams an MP4 without forwarding visitor headers to either upstream', async () => {
    replies.push(videoInfo(), new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' } }));
    const response = await videoRequest();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('video/mp4');
    expect(response.headers.get('X-Audio-Title')).toBe('Public%20test%20video');
    expect(response.headers.get('X-Audio-Bytes')).toBe('4');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4]);
    expect(requests).toHaveLength(2);
    expect(new URL(requests[0].url).origin).toBe('https://prexzyapis.com');
    expect(new URL(requests[0].url).pathname).toBe('/download/ytdlv8');
    expect(new URL(requests[0].url).searchParams.get('url')).toBe('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    expect(requests[1].url).toBe('https://rr1.example.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18');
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
    replies.push(Response.json({ status: false, error: 'YouTube API returned invalid response' }, { status: 500 }));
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
  it('refuses adaptive silent video links and known overlong videos before transfer', async () => {
    replies.push(videoInfo('https://rr1.example.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=137'));
    expect((await videoRequest()).status).toBe(502);
    replies.push(videoInfo('https://rr1.example.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18&dur=601'));
    expect((await videoRequest()).status).toBe(422);
    expect(requests).toHaveLength(2);
  });

  it('streams a validated browser-resolved source without looking it up again', async () => {
    const source = 'https://video.example.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18';
    replies.push(new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' } }));
    const response = await videoRequest({ mediaUrl: source, title: 'Browser video' });
    expect(response.status).toBe(200); expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(requests).toHaveLength(1); expect(requests[0].url).toBe(source);
    expect(response.headers.get('X-Audio-Title')).toBe('Browser%20video');
  });
  it('rejects caller-supplied private addresses and silent streams before fetching', async () => {
    for (const mediaUrl of ['https://127.0.0.1/private', 'https://untrusted.example/video', 'https://video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=137', 'https://user:password@video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18']) {
      expect((await videoRequest({ mediaUrl, title: 'Test' })).status).toBe(400);
    }
    expect(requests).toHaveLength(0);
  });
  it('permits MP4 preflights only from the two published Pages addresses', async () => {
    for (const origin of ['https://stemify.arnv.in', 'https://stemify-audio.pages.dev']) {
      const response = await runtime.dispatchFetch('https://stemify.example/api/youtube/video', { method: 'OPTIONS', headers: { Origin: origin, 'Sec-Fetch-Site': 'cross-site', 'Access-Control-Request-Method': 'POST' } });
      expect(response.status).toBe(204); expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    }
    const rejected = await runtime.dispatchFetch('https://stemify.example/api/youtube/video', { method: 'OPTIONS', headers: { Origin: 'https://untrusted.example', 'Sec-Fetch-Site': 'cross-site' } });
    expect(rejected.status).toBe(403); expect(rejected.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect(requests).toHaveLength(0);
  });
  it('streams the custom-domain MP4 response with its readable download metadata', async () => {
    replies.push(new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' } }));
    const response = await runtime.dispatchFetch('https://stemify.example/api/youtube/video', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://stemify.arnv.in', 'Sec-Fetch-Site': 'cross-site', 'CF-Connecting-IP': '203.0.113.' + address }, body: JSON.stringify({ url: 'https://youtu.be/jNQXAC9IVRw', mediaUrl: 'https://video.googlevideo.com/videoplayback?mime=video%2Fmp4&itag=18', title: 'Test' }) });
    expect(response.status).toBe(200); expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://stemify.arnv.in');
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('X-Audio-Title');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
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
