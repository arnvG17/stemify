import { afterEach, expect, it, vi } from 'vitest';
import proxy from '../deploy/stemify-audio/pages-worker.mjs';
import worker from '../server/worker.ts';

afterEach(() => vi.unstubAllGlobals());
it('serves Pages assets and forwards only YouTube requests to the fixed backend without private headers', async () => {
  const assets = { fetch: vi.fn().mockResolvedValue(new Response('asset')) };
  expect(await (await proxy.fetch(new Request('https://stemify.arnv.in/'), { ASSETS: assets })).text()).toBe('asset');
  const upstream = vi.fn().mockResolvedValue(new Response('mp3', { headers: { 'Content-Type': 'audio/mpeg' } })); vi.stubGlobal('fetch', upstream);
  const response = await proxy.fetch(new Request('https://stemify.arnv.in/api/youtube/import', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://stemify.arnv.in', Cookie: 'private', Authorization: 'private' }, body: '{"url":"https://youtu.be/jNQXAC9IVRw"}' }), {});
  expect(await response.text()).toBe('mp3');
  const [target, options] = upstream.mock.calls[0];
  expect(target).toBe('https://stemify.kriv.workers.dev/api/youtube/import');
  expect(options.headers.get('Origin')).toBe('https://stemify.kriv.workers.dev');
  expect(options.headers.has('Cookie')).toBe(false); expect(options.headers.has('Authorization')).toBe(false);
});
it('rejects cross-site API calls before forwarding to the shared backend', async () => {
  const upstream = vi.fn(); vi.stubGlobal('fetch', upstream);
  const response = await proxy.fetch(new Request('https://stemify.arnv.in/api/youtube/video', { headers: { Origin: 'https://untrusted.example' } }), {});
  expect(response.status).toBe(403); expect(upstream).not.toHaveBeenCalled();
});

for (const [name, handler] of [['Pages', proxy], ['Worker', worker]]) {
  it(name + ' serves fresh document HTML but preserves video asset caching', async () => {
    const assets = { fetch: vi.fn()
      .mockResolvedValueOnce(new Response('<html>new build</html>', { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Embedder-Policy': 'require-corp' } }))
      .mockResolvedValueOnce(new Response('video', { headers: { 'Content-Type': 'video/webm', 'Cache-Control': 'public, max-age=86400' } })) };
    const html = await handler.fetch(new Request('https://stemify.arnv.in/'), { ASSETS: assets });
    expect(await html.text()).toBe('<html>new build</html>');
    expect(html.headers.get('Cache-Control')).toContain('no-store');
    expect(html.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    const video = await handler.fetch(new Request('https://stemify.arnv.in/assets/stem-walkthrough.webm'), { ASSETS: assets });
    expect(video.headers.get('Cache-Control')).toBe('public, max-age=86400');
  });
}
