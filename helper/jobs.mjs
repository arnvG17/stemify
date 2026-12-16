import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readdir, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { normalizeYoutubeUrl } from './youtube-url.mjs';

export const MAX_BYTES = 300 * 1024 * 1024;
const ACTIVE = new Set(['checking', 'downloading', 'converting']);
export function validateMetadata(info) {
  if (info._type === 'playlist' || info.is_live || ['is_live', 'is_upcoming', 'post_live'].includes(info.live_status)) throw new Error('Live streams, upcoming videos and playlists cannot be imported.');
  if (!Number.isFinite(info.duration) || info.duration <= 0) throw new Error('The video has no reliable duration. Choose a finished, public video.');
  if (info.duration > 600) throw new Error('This video is longer than 10 minutes. Choose a shorter video.');
  return { title: String(info.title || 'YouTube audio').slice(0, 180), duration: info.duration };
}
function publicError(error) {
  const message = String(error?.message || error);
  if (/longer than|duration|Live streams|cancelled|size limit|timed out|not installed/.test(message)) return message;
  if (/sign in|private|not available|unavailable|age.restrict|members.only|copyright|403|429|bot/i.test(message)) return 'YouTube did not make this video available. Try a different public video, or try again later.';
  return 'The download or MP3 conversion failed. Try a different public video, or try again later.';
}
export class ImportJobs {
  static async create(tools, options = {}) {
    const root = await mkdtemp(join(tmpdir(), 'audio-lab-helper-'));
    return new ImportJobs(root, tools, options);
  }
  constructor(root, tools, { spawnProcess = spawn, timeoutMs = 10 * 60_000, maximumActive = 1, maximumJobs = 12 } = {}) {
    this.root = resolve(root); this.tools = tools; this.spawnProcess = spawnProcess; this.timeoutMs = timeoutMs; this.maximumActive = maximumActive; this.maximumJobs = maximumJobs; this.jobs = new Map();
    this.timer = setInterval(() => { for (const job of this.jobs.values()) if (Date.now() - job.updated > 10 * 60_000) void this.discard(job.id); }, 30_000);
    this.timer.unref();
  }
  get(id, origin) { const job = this.jobs.get(id); return job?.origin === origin ? job : undefined; }
  status(job) { return { id: job.id, stage: job.stage, progress: job.progress, detail: job.detail, title: job.title, duration: job.duration, error: job.error }; }
  update(job, values) { Object.assign(job, values, { updated: Date.now() }); }
  create(url, origin) {
    url = normalizeYoutubeUrl(url);
    const active = [...this.jobs.values()].filter(job => ACTIVE.has(job.stage));
    if (active.some(job => job.origin === origin)) throw Object.assign(new Error('Another video is already importing. Wait or cancel it first.'), { status: 409 });
    if (active.length >= this.maximumActive || this.jobs.size >= this.maximumJobs) throw Object.assign(new Error('The import service is busy. Please try again shortly.'), { status: 429 });
    const job = { id: randomUUID(), origin, url, stage: 'checking', progress: 0, detail: 'Checking the video…', updated: Date.now(), cancelled: false };
    job.directory = join(this.root, job.id); this.jobs.set(job.id, job);
    job.task = this.run(job); return job;
  }
  async removeDirectory(path) {
    const target = resolve(path);
    if (target !== this.root && !target.startsWith(this.root + sep)) throw new Error('Refusing to remove an unowned path.');
    await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
  async kill(job) {
    const child = job.child;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
      await new Promise(resolve => {
        const fallback = () => { try { child.kill('SIGKILL'); } catch { /* Already exited. */ } resolve(); };
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', shell: false });
        killer.once('error', fallback); killer.once('close', code => { if (code) fallback(); else resolve(); });
      });
    } else {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* Already exited. */ } }
    }
  }
  async runCommand(job, executable, args, onLine, maximumMs = this.timeoutMs) {
    if (job.cancelled) throw new Error('Import cancelled.');
    return new Promise((resolve, reject) => {
      const child = this.spawnProcess(executable, args, { cwd: job.directory, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;
      let output = '', pending = '', failure, errorText = '';
      const abort = message => { if (failure) return; failure = new Error(message); void this.kill(job); };
      const timeout = setTimeout(() => abort('The import timed out. Try again with a shorter video.'), maximumMs);
      let checkingSize = false;
      const sizeTimer = setInterval(async () => {
        if (checkingSize) return; checkingSize = true;
        try {
          let total = 0;
          for (const name of await readdir(job.directory)) total += (await stat(join(job.directory, name))).size;
          if (total > MAX_BYTES) abort('The download exceeded the 300 MiB size limit.');
        } catch { /* Directory may have just been cancelled. */ }
        finally { checkingSize = false; }
      }, 500);
      child.stdout.on('data', chunk => {
        const text = chunk.toString(); output += text;
        if (output.length > 4 * 1024 * 1024) { abort('The video metadata exceeded the size limit.'); return; }
        pending += text;
        const lines = pending.split(/\r?\n/); pending = lines.pop() ?? '';
        for (const line of lines) onLine?.(line);
      });
      child.stderr.on('data', chunk => { errorText = (errorText + chunk.toString()).slice(-12000); });
      const finish = error => {
        clearTimeout(timeout); clearInterval(sizeTimer);
        if (job.child === child) job.child = undefined;
        if (error) reject(error); else resolve(output);
      };
      child.once('error', error => finish(new Error(error.code === 'ENOENT' ? 'A download dependency is not installed. The import service needs to be updated.' : error.message)));
      child.once('close', code => finish(job.cancelled ? new Error('Import cancelled.') : failure || (code !== 0 ? new Error(errorText || 'Download failed.') : undefined)));
    });
  }
  async run(job) {
    try {
      await mkdir(job.directory);
      const common = ['--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--no-playlist', '--no-remote-components', '--no-js-runtimes', '--js-runtimes', `node:${process.execPath}`, '--socket-timeout', '20', '--retries', '2', '--fragment-retries', '2'];
      const metadata = JSON.parse(await this.runCommand(job, this.tools.ytdlp, [...common, '--dump-single-json', '--skip-download', '--', job.url], undefined, 120_000));
      const info = validateMetadata(metadata);
      if (job.cancelled) throw new Error('Import cancelled.');
      this.update(job, { ...info, stage: 'downloading', progress: 0, detail: `Downloading ${info.title}…` });
      await this.runCommand(job, this.tools.ytdlp, [...common, '--format', 'bestaudio/best[height<=480]', '--max-filesize', String(MAX_BYTES), '--match-filters', '!is_live & duration<=600', '--newline', '--progress', '--progress-delta', '0.2', '--progress-template', 'download:AL_PROGRESS:%(progress._percent_str)s', '--progress-template', 'postprocess:AL_CONVERT', '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '0', '--ffmpeg-location', this.tools.ffmpegDirectory, '--output', join(job.directory, 'audio.%(ext)s'), '--', job.url], line => {
        if (job.cancelled) return;
        const percent = /^AL_PROGRESS:\s*([\d.]+)%/.exec(line);
        if (percent && job.stage === 'downloading') this.update(job, { progress: Math.min(1, Number(percent[1]) / 100), detail: 'Downloading audio…' });
        if (line === 'AL_CONVERT') this.update(job, { stage: 'converting', progress: 0, detail: 'Preparing MP3 audio…' });
      });
      if (job.cancelled) throw new Error('Import cancelled.');
      const file = join(job.directory, 'audio.mp3'), details = await stat(file);
      if (!details.isFile() || !details.size || details.size > MAX_BYTES) throw new Error('The MP3 exceeded the size limit.');
      const probe = JSON.parse(await this.runCommand(job, this.tools.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file], undefined, 30_000));
      const duration = Number(probe.format?.duration);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 600.1) throw new Error('The downloaded audio has an invalid duration or is longer than 10 minutes.');
      if (job.cancelled) throw new Error('Import cancelled.');
      this.update(job, { file, size: details.size, stage: 'ready', progress: 1, detail: 'Audio ready to import.' });
    } catch (error) {
      this.update(job, { stage: job.cancelled ? 'cancelled' : 'failed', detail: '', error: job.cancelled ? undefined : publicError(error) });
      await this.removeDirectory(job.directory).catch(() => {});
    }
  }
  async discard(id) {
    const job = this.jobs.get(id); if (!job) return;
    job.cancelled = true; await this.kill(job); await job.task;
    await this.removeDirectory(job.directory).catch(() => {}); this.jobs.delete(id);
  }
  async close() { clearInterval(this.timer); await Promise.all([...this.jobs.keys()].map(id => this.discard(id))); await this.removeDirectory(this.root); }
}
