import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Real SQLite-backed Durable Object, mocked Vercel provisioning and media.
// No external network, user files or deployment keys are needed.
let starts = 0, stops = 0;
const mf = new Miniflare(await convertV4MiniflareOptions({
  compatibilityDate: '2026-09-01',
  modules: await Promise.all(['coordinator.mjs', 'limits.mjs'].map(async file => ({
    type: 'ESModule', path: file, contents: await readFile('deploy/phone/' + file, 'utf8'),
  }))),
  durableObjects: { SLOTS: { className: 'Slots', useSQLite: true } },
  bindings: { HOBBY_VERIFIED: 'yes', LAUNCH_URL: 'https://launcher.invalid', PROXY_KEY: 'test', LAUNCH_SECRET: 'test' },
  outboundService: async request => {
    const url = new URL(request.url);
    if (url.hostname === 'launcher.invalid') {
      assert.equal(request.headers.get('Authorization'), 'Bearer test');
      const body = await request.json();
      if (body.stop) { stops++; return new Response(null, { status: 204 }); }
      starts++;
      return Response.json({ origin: 'https://machine.invalid' });
    }
    assert.equal(url.hostname, 'machine.invalid');
    if (url.pathname === '/upload') {
      assert.equal((await request.arrayBuffer()).byteLength, 8);
      return new Response(null, { status: 202 });
    }
    if (url.pathname === '/status') return Response.json({ state: 'ready', remainingMs: 300000 });
    return new Response('authorized');
  },
}));
const call = (action, key = '', get = false) => mf.dispatchFetch('https://local.invalid/api/phone/' + action, {
  method: get ? 'GET' : 'POST', headers: { 'X-Proxy-Key': 'test', Authorization: 'Bearer ' + key },
  body: get ? undefined : action === 'upload' ? new Uint8Array(8) : JSON.stringify({ bytes: 8, seconds: 30 }),
});
try {
  const reservations = await Promise.all(Array.from({ length: 4 }, () => call('reserve')));
  assert.deepEqual(reservations.map(r => r.status).sort(), [200, 200, 200, 409]);
  assert.equal(starts, 3);
  const keys = await Promise.all(reservations.filter(r => r.ok).map(async r => (await r.json()).key));
  const [pending, other] = keys;
  assert.equal((await call('upload', pending)).status, 202);
  assert.equal((await call('upload', pending)).status, 410);
  assert.equal((await call('Vocals.mp3', pending, true)).status, 410);
  assert.equal((await call('status', pending)).status, 200);
  const claims = await Promise.all([call('claim', pending), call('claim', pending)]);
  assert.deepEqual(claims.map(r => r.status).sort(), [200, 410]);
  const ready = (await claims.find(r => r.ok).json()).key;
  assert.equal((await call('Instrumental.wav', pending, true)).status, 410);
  assert.equal((await call('Instrumental.wav', ready, true)).status, 200);
  assert.equal((await call('Vocals.mp3', ready, true)).status, 200);
  assert.equal((await call('cancel', ready)).status, 200);
  assert.equal((await call('Vocals.mp3', ready, true)).status, 410);
  assert.equal((await call('cancel', other)).status, 200);
  assert.equal(stops, 1);
  assert.equal((await call('reserve')).status, 200);
  assert.equal((await call('reserve')).status, 200);
  await call('cancel', keys[2]);
  assert.equal((await call('reserve')).status, 429);
  console.log('Passed shared reservations, single-use upload and claim, downloads, deletion and quota refusal.');
} finally { await mf.dispose(); }
