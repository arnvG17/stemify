import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ImportJobs } from './jobs.mjs';

const DEFAULT_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:4173', 'http://localhost:4173', 'https://stemify.kriv.workers.dev'];
const escapeHtml = value => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
export async function startHelper({ port = 8765, origins = DEFAULT_ORIGINS, token, tools, jobs } = {}) {
  const directory = join(import.meta.dirname, '.tools');
  await mkdir(directory, { recursive: true });
  if (!token) {
    const path = join(directory, 'pairing-key');
    try { token = (await readFile(path, 'utf8')).trim(); } catch { token = randomBytes(32).toString('base64url'); await writeFile(path, token, { mode: 0o600, flag: 'wx' }); }
    if (!/^[\w-]{43}$/.test(token)) throw new Error('Invalid helper pairing key. Remove helper/.tools/pairing-key and restart.');
  }
  const allowed = new Set(origins.map(value => { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value) throw new Error('Pass an exact application origin.'); return value; }));
  const bin = join(directory, 'bin');
  tools ??= { ytdlp: process.env.AUDIO_LAB_YTDLP || join(bin, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'), ffprobe: process.env.AUDIO_LAB_FFPROBE || join(bin, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'), ffmpegDirectory: process.env.AUDIO_LAB_FFMPEG_DIR || bin };
  jobs ??= await ImportJobs.create(tools);
  const ready = () => existsSync(tools.ytdlp) && existsSync(tools.ffprobe) && existsSync(join(tools.ffmpegDirectory, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'));
  const server = createServer(async (req, res) => {
    const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (req.headers.host !== `127.0.0.1:${server.address().port}`) return json(403, { error: 'Use the loopback helper address.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/connect') {
      const app = url.searchParams.get('app') || DEFAULT_ORIGINS[0];
      if (!allowed.has(app)) return json(403, { error: 'This application origin is not allowed. Start the helper with --origin followed by the application origin.' });
      const tool = ['tempo', 'stems', 'vocals'].includes(url.searchParams.get('tool')) ? url.searchParams.get('tool') : 'tempo';
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'DENY');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Connect Stemify</title><style>body{font:17px system-ui;background:#f7f8f3;color:#263020;max-width:560px;margin:12vh auto;padding:24px;line-height:1.7}a{display:inline-block;padding:12px 20px;background:#d7ef9a;border-radius:8px;color:inherit}small{display:block;margin-top:24px}</style><h1>Connect your local helper</h1><p>Allow Stemify at <strong>${escapeHtml(app)}</strong> to download the YouTube videos you choose on this computer.</p><a href="${escapeHtml(`${app}/#${tool}?helper=${token}`)}">Connect to Stemify</a><small>Keep the helper running while importing. Your audio processing stays in the browser.</small>`);
    }
    const origin = req.headers.origin;
    if (!origin || !allowed.has(origin)) return json(403, { error: 'Application origin is not allowed.' });
    res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.writeHead(204); return res.end();
    }
    const supplied = Buffer.from((req.headers.authorization || '').replace(/^Bearer /, '')), expected = Buffer.from(token);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return json(401, { error: 'Connect this browser to the helper first.' });
    try {
      if (req.method === 'GET' && url.pathname === '/health') return json(200, { service: 'audio-lab-helper', version: 1, ready: ready() });
      if (req.method === 'POST' && url.pathname === '/imports') {
        if (!ready()) return json(503, { error: 'Run the helper Setup, then restart the helper.' });
        if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'Send JSON.' });
        let body = '';
        for await (const chunk of req) { body += chunk; if (Buffer.byteLength(body) > 4096) return json(413, { error: 'The video link is too long.' }); }
        let value; try { value = JSON.parse(body); } catch { return json(400, { error: 'Invalid import request.' }); }
        let job; try { job = jobs.create(value.url, origin); } catch (error) { return json(error.status || 400, { error: error.message }); }
        return json(201, jobs.status(job));
      }
      const match = /^\/imports\/([a-f0-9-]{36})(\/audio)?$/.exec(url.pathname);
      const job = match && jobs.get(match[1], origin);
      if (!job) return json(404, { error: 'Import not found. Paste the link again.' });
      if (req.method === 'DELETE' && !match[2]) { await jobs.discard(job.id); res.writeHead(204); return res.end(); }
      if (req.method === 'GET' && !match[2]) return json(200, jobs.status(job));
      if (req.method === 'GET' && match[2]) {
        if (job.stage !== 'ready' || job.cancelled) return json(409, { error: 'The audio is not ready yet.' });
        res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': job.size });
        const stream = createReadStream(job.file); stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res); return;
      }
      json(405, { error: 'Unsupported operation.' });
    } catch { if (!res.headersSent) json(500, { error: 'The helper could not finish this request. Restart it and try again.' }); else res.destroy(); }
  });
  server.requestTimeout = 15_000; server.headersTimeout = 10_000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { server, jobs, token, port: server.address().port, async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await jobs.close(); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const origins = [...DEFAULT_ORIGINS];
  for (let i = 2; i < process.argv.length; i++) { if (process.argv[i] !== '--origin' || !process.argv[i + 1]) throw new Error('Usage: node server.mjs [--origin https://your-app.example]'); origins.push(process.argv[++i]); }
  const helper = await startHelper({ origins });
  console.log(`Stemify local helper is running at http://127.0.0.1:${helper.port}\nOpen Stemify and choose Import from YouTube → Connect helper.\nKeep this terminal open. Press Ctrl+C to stop.`);
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { if (stopping) return; stopping = true; await helper.close(); process.exit(0); });
}
