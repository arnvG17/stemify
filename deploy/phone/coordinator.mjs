import { DurableObject } from 'cloudflare:workers';
import { access, capacity } from './limits.mjs';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const token = () => crypto.randomUUID() + crypto.randomUUID();

export default {
  async fetch(request, env) {
    if (env.HOBBY_VERIFIED !== 'yes' || !env.PROXY_KEY || !env.LAUNCH_SECRET ||
        request.headers.get('X-Proxy-Key') !== env.PROXY_KEY) return json({}, 503);
    return env.SLOTS.getByName('both-sites').fetch(request);
  },
};

export class Slots extends DurableObject {
  get kv() { return this.ctx.storage.kv; }
  jobs() { return [...this.kv.list({ prefix: 'job:' })].map(([, value]) => value); }
  async launch(body) {
    const response = await fetch(this.env.LAUNCH_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.env.LAUNCH_SECRET },
      redirect: 'manual', body: JSON.stringify(body), signal: AbortSignal.timeout(body.stop ? 10000 : 150000),
    });
    if (!response.ok) throw Error('Sandbox unavailable');
    if (!body.stop) return response.json();
  }
  async remove(job) {
    const id = 'job:' + job.name;
    if (!this.kv.get(id)) return;
    job.deleting = true;
    this.kv.put(id, job);
    // A final authorized download can finish. A closed lease never accepts new reads.
    if (job.drainUntil > Date.now()) return;
    try { await this.launch({ name: job.name, stop: true }); }
    catch { if (Date.now() < job.created + 29 * 60000) return; }
    this.kv.delete(id);
  }
  async alarm() {
    const jobs = this.jobs();
    if (!jobs.length) return;
    await this.ctx.storage.setAlarm(Date.now() + 15000);
    for (const job of jobs) {
      if (job.deleting || job.expires <= Date.now()) await this.remove(job);
      else if (job.sent && !job.ready) {
        // Independent of browser polling, including after the tab disappears.
        try { await this.status(job); } catch { /* Recheck at the next alarm. */ }
      }
    }
  }
  forward(job, path, body) {
    const headers = new Headers({ Authorization: 'Bearer ' + job.secret });
    if (body) headers.set('Content-Type', 'application/octet-stream');
    return fetch(job.origin + '/' + path, { headers, method: body ? 'POST' : 'GET', body, redirect: 'manual' });
  }
  async status(job) {
    const start = Date.now();
    const response = await this.forward(job, 'status');
    if (!response.ok) throw Error('Status unavailable');
    const status = await response.json();
    // Re-read after network IO. Never overwrite a concurrent claim or deletion.
    const current = this.kv.get('job:' + job.name);
    if (!current || current.deleting || current.claimed) return json({}, 410);
    if (status.state === 'failed') await this.remove(current);
    else if (status.state === 'ready' && !current.ready) {
      current.ready = true;
      current.expires = Math.min(current.expires, start + Math.min(300000, status.remainingMs));
      this.kv.put('job:' + job.name, current);
    }
    return json(status);
  }
  async fetch(request) {
    const action = new URL(request.url).pathname.split('/').pop();
    if (action === 'check' || action === 'reserve') {
      if (request.method !== 'POST' || !request.headers.has('Content-Length') || Number(request.headers.get('Content-Length')) > 512) return json({}, 400);
      const payload = await request.json().catch(() => null);
      if (!payload) return json({}, 400);
      const { bytes, seconds } = payload;
      const now = Date.now(), charges = (this.kv.get('charges') || []).filter(at => at > now - 31 * 86400_000);
      const code = capacity(this.jobs(), charges, bytes, seconds, now);
      if (code !== 200 || action === 'check') return json({ available: code === 200 }, code);
      // No await between checking capacity and writing the reservation.
      const job = { key: token(), name: 'stemify-' + crypto.randomUUID(), secret: token(), bytes, created: now, expires: now + 300000 };
      const id = 'job:' + job.name;
      this.kv.put(id, job);
      this.kv.put('charges', [...charges, now]);
      if (!await this.ctx.storage.getAlarm()) await this.ctx.storage.setAlarm(now + 15000);
      try {
        const { origin } = await this.launch({ name: job.name, bytes, secret: job.secret });
        if (new URL(origin).protocol !== 'https:') throw Error('Invalid sandbox');
        this.kv.put(id, { ...job, origin, expires: Date.now() + 135000 });
        return json({ key: job.key });
      } catch { await this.remove(job); return json({}, 503); }
    }
    const job = this.jobs().find(entry => request.headers.get('Authorization') === 'Bearer ' + entry.key);
    if (!access(job, request.method, action, Date.now())) return json({}, 410);
    const id = 'job:' + job.name;
    if (action === 'cancel') { await this.remove(job); return json({}); }
    if (action === 'upload') {
      if (!request.body || Number(request.headers.get('Content-Length')) !== job.bytes) return json({}, 413);
      job.sent = true;
      job.expires = job.created + 25 * 60000;
      this.kv.put(id, job);
      try {
        const response = await this.forward(job, 'upload', request.body);
        if (response.status === 202) return json({}, 202);
      } catch { /* Stop a machine that failed during upload. */ }
      await this.remove(job);
      return json({}, 503);
    }
    if (action === 'status') return this.status(job);
    if (action === 'claim') {
      job.claimed = true;
      job.key = token();
      this.kv.put(id, job);
      return json({ key: job.key, remainingMs: job.expires - Date.now() });
    }
    // Bound playback switches and downloads against the transfer reservation.
    const size = action.endsWith('.wav') ? 107000000 : 15000000;
    if ((job.transferred || 0) + size > 1400000000) return json({}, 429);
    job.transferred = (job.transferred || 0) + size;
    job.drainUntil = Date.now() + 60000;
    this.kv.put(id, job);
    return this.forward(job, action);
  }
}
