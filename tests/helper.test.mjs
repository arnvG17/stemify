import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { mkdtemp, mkdir, writeFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { normalizeYoutubeUrl } from '../helper/youtube-url.mjs';
import { ImportJobs, validateMetadata } from '../helper/jobs.mjs';
import { startHelper } from '../helper/server.mjs';

describe('YouTube URL boundary', () => {
  it.each(['https://youtu.be/BaW_jenozKc?t=1', 'https://www.youtube.com/watch?v=BaW_jenozKc&list=abc', 'https://m.youtube.com/shorts/BaW_jenozKc', 'https://music.youtube.com/watch?v=BaW_jenozKc'])('normalizes one video: %s', input => expect(normalizeYoutubeUrl(input)).toBe('https://www.youtube.com/watch?v=BaW_jenozKc'));
  it.each(['file:///etc/passwd', 'http://127.0.0.1/video', 'https://youtube.com.evil.test/watch?v=BaW_jenozKc', 'https://user:pass@youtube.com/watch?v=BaW_jenozKc', 'https://www.youtube.com/playlist?list=abc', 'https://www.youtube.com/watch?v=bad%3Bcommand', 'https://youtube.com:444/watch?v=BaW_jenozKc'])('rejects unsupported URLs: %s', input => expect(() => normalizeYoutubeUrl(input)).toThrow());
  it('rejects unbounded, live and overlong media before downloading', () => {
    for (const info of [{ duration: 601 }, { duration: null }, { duration: 10, is_live: true }, { duration: 10, live_status: 'is_upcoming' }]) expect(() => validateMetadata(info)).toThrow();
    expect(validateMetadata({ title: 'Exactly ten minutes', duration: 600 })).toMatchObject({ duration: 600 });
  });
});

describe('local helper API and cleanup', () => {
  let helper, jobs, bin;
  const origin = 'http://127.0.0.1:5173', token = 'a'.repeat(43), secondOrigin = 'http://127.0.0.1:4173';
  const fixture = resolve('tests/fixtures/helper-process.mjs');
  const request = (path, options = {}) => fetch(`http://127.0.0.1:${helper.port}${path}`, { ...options, headers: { Origin: origin, Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  beforeEach(async () => {
    bin = await mkdtemp(join(tmpdir(), 'audio-lab-helper-test-bin-'));
    await mkdir(join(bin, 'bin'));
    const executable = name => process.platform === 'win32' ? name + '.exe' : name;
    for (const name of ['yt-dlp', 'ffmpeg', 'ffprobe']) await writeFile(join(bin, 'bin', executable(name)), 'fixture');
    const tools = { ytdlp: join(bin, 'bin', executable('yt-dlp')), ffprobe: join(bin, 'bin', executable('ffprobe')), ffmpegDirectory: join(bin, 'bin') };
    jobs = await ImportJobs.create(tools, { spawnProcess: (executable, args, options) => spawn(process.execPath, [fixture, executable === tools.ffprobe ? 'probe' : 'download', ...args], options), timeoutMs: 5000 });
    helper = await startHelper({ port: 0, origins: [origin, secondOrigin], token, tools, jobs });
  });
  afterEach(async () => {
    await helper?.close();
    // This directory is the exact task-owned mkdtemp return value.
    if (bin && resolve(bin).startsWith(resolve(tmpdir()) + sep + 'audio-lab-helper-test-bin-')) await rm(bin, { recursive: true, force: true });
  });
  it('requires both a paired key and an explicitly allowed origin', async () => {
    expect((await request('/health', { headers: { Authorization: '' } })).status).toBe(401);
    expect((await request('/health', { headers: { Origin: 'https://untrusted.example' } })).status).toBe(403);
    expect((await fetch(`http://127.0.0.1:${helper.port}/health`)).status).toBe(403);
    const health = await request('/health');
    expect(health.headers.get('access-control-allow-origin')).toBe(origin);
    expect(await health.json()).toMatchObject({ service: 'audio-lab-helper', ready: true });
    const preflight = await request('/imports', { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-private-network')).toBe('true');
  });
  it('rejects a forged host and refuses pairing redirects to unapproved websites', async () => {
    const forged = await new Promise((resolve, reject) => {
      const request = httpRequest({ hostname: '127.0.0.1', port: helper.port, path: '/health', headers: { Host: 'attacker.example', Origin: origin, Authorization: `Bearer ${token}` } }, response => { response.resume(); resolve(response.statusCode); });
      request.on('error', reject); request.end();
    });
    expect(forged).toBe(403);
    expect((await request('/connect?app=https://attacker.example')).status).toBe(403);
    const page = await request(`/connect?app=${encodeURIComponent(origin)}&tool=stems`);
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    expect(await page.text()).toContain(`#stems?helper=${token}`);
  });
  it('imports through child processes, protects ownership, and deletes temporary audio', async () => {
    const created = await request('/imports', { method: 'POST', body: JSON.stringify({ url: 'https://youtu.be/BaW_jenozKc' }) });
    expect(created.status).toBe(201); const job = await created.json();
    await expect.poll(async () => (await (await request(`/imports/${job.id}`)).json()).stage, { timeout: 5000 }).toBe('ready');
    expect((await request(`/imports/${job.id}`, { headers: { Origin: secondOrigin } })).status).toBe(404);
    const audio = await request(`/imports/${job.id}/audio`);
    expect(audio.headers.get('content-type')).toBe('audio/mpeg');
    expect(Array.from(new Uint8Array(await audio.arrayBuffer()))).toEqual([1, 2, 3, 4]);
    const directory = jobs.get(job.id, origin).directory;
    expect((await request(`/imports/${job.id}`, { method: 'DELETE' })).status).toBe(204);
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('cancels a running download, prevents concurrent jobs, and leaves no ready result', async () => {
    const created = await request('/imports', { method: 'POST', body: JSON.stringify({ url: 'https://youtu.be/slow0000000' }) });
    const job = await created.json();
    await expect.poll(async () => (await (await request(`/imports/${job.id}`)).json()).stage).toBe('downloading');
    expect((await request('/imports', { method: 'POST', body: JSON.stringify({ url: 'https://youtu.be/BaW_jenozKc' }) })).status).toBe(409);
    const directory = jobs.get(job.id, origin).directory;
    await request(`/imports/${job.id}`, { method: 'DELETE' });
    expect((await request(`/imports/${job.id}/audio`)).status).toBe(404);
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
