// The custom hostname uses Pages with external DNS. Share the YouTube backend
// while keeping all browser assets and requests on the site's own origin.
const backend = 'https://stemify.kriv.workers.dev';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/phone/')) {
      const secret = env.PHONE_PROXY_KEY;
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
    if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return Response.json({ error: 'Open Stemify to download a YouTube video.' }, { status: 403 });
    const headers = new Headers({ Origin: backend, 'Sec-Fetch-Site': 'same-origin' });
    if (request.headers.has('Content-Type')) headers.set('Content-Type', request.headers.get('Content-Type'));
    try {
      return await fetch(backend + url.pathname + url.search, { method: request.method, headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        signal: request.signal, redirect: 'manual' });
    } catch { return Response.json({ error: 'YouTube download is temporarily unavailable. Try again shortly.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
  },
};
