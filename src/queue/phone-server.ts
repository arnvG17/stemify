import type { Stage } from '../core/types';
import { isMobileDevice } from '../core/device';

const root = '/api/phone/';
const grant = 'stemify-vercel-v1', active = 'stemify-phone-active-v1';
// Both sites stay local until the shared coordinator has passed live checks.
export const enabled = () => import.meta.env.VITE_PHONE_SERVER === 'verified' && isMobileDevice();
export function permitted() {
  try { return localStorage.getItem(grant) === 'yes'; } catch { return false; }
}
export function allowServer(allow: boolean) {
  try { if (allow) localStorage.setItem(grant, 'yes'); else localStorage.removeItem(grant); } catch { /* Ask next time. */ }
}
export interface Pending { key: string; started: number; }
export interface Ready { key: string; expires: number; }
export type Update = (stage: Stage, progress: number, etaSeconds?: number) => void;
export function pendingJob(): Pending | undefined {
  if (!enabled()) return;
  try {
    const data = JSON.parse(sessionStorage.getItem(active) || 'null');
    if (data?.started > Date.now() - 1800000 && typeof data.key === 'string') return data;
  } catch { /* No stored job. */ }
}
function save(job?: Pending) {
  try { if (job) sessionStorage.setItem(active, JSON.stringify(job)); else sessionStorage.removeItem(active); } catch { /* Private browsing. */ }
}
function headers(key: string) { return { Authorization: 'Bearer ' + key }; }
export function revoke(key: string) {
  if (pendingJob()?.key === key) save();
  void fetch(root + 'cancel', { method: 'POST', headers: headers(key), keepalive: true }).catch(() => {});
}
const problems: Record<number, string> = {
  409: 'All three server slots are busy.', 410: 'This server job expired.',
  413: 'This recording exceeds the server limit.', 429: 'The free server allowance is used up.',
};
async function command(path: string, signal: AbortSignal, key = '', body?: object) {
  const response = await fetch(root + path, {
    method: 'POST', cache: 'no-store', redirect: 'error',
    headers: { ...headers(key), 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}), signal: AbortSignal.any([signal, AbortSignal.timeout(path === 'reserve' ? 155000 : 15000)]),
  });
  if (!response.ok) throw new Error(problems[response.status] || 'The free server is unavailable.');
  return response.json();
}

export async function available(seconds: number, bytes: number, signal: AbortSignal) {
  if (!enabled()) return false;
  return (await command('check', signal, '', { bytes, seconds })).available === true;
}

export async function upload(file: File, seconds: number, started: number, signal: AbortSignal, update: Update): Promise<Pending> {
  if (!enabled()) throw new Error('Server processing is unavailable.');
  const { key } = await command('reserve', signal, '', { bytes: file.size, seconds });
  if (!key) throw new Error('No server slot was available.');
  try {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const request = new XMLHttpRequest(), begin = performance.now();
      request.open('POST', root + 'upload');
      request.timeout = 120000;
      request.setRequestHeader('Authorization', headers(key).Authorization);
      request.setRequestHeader('Content-Type', 'application/octet-stream');
      const cancel = () => request.abort();
      signal.addEventListener('abort', cancel, { once: true });
      request.upload.onprogress = e => {
        const progress = e.loaded / file.size;
        update('uploading', progress, progress && progress < 1 ? (performance.now() - begin) / 1000 * (1 - progress) / progress : undefined);
      };
      request.onloadend = () => {
        signal.removeEventListener('abort', cancel);
        if (request.status === 202) resolve();
        else reject(new Error('The upload stopped. Your file is still selected.'));
      };
      update('uploading', 0);
      request.send(file);
    });
    signal.throwIfAborted();
    const job = { key, started };
    save(job);
    return job;
  } catch (error) { revoke(key); throw error; }
}

export async function follow(job: Pending, signal: AbortSignal, update: Update): Promise<Ready> {
  let missed = 0;
  while (!signal.aborted) {
    try {
      const status = await command('status', signal, job.key);
      missed = 0;
      if (status.state === 'failed') throw new Error('The server could not separate this recording.');
      if (status.state === 'ready') {
        // Exchange the resumable processing key once. Never persist the result key.
        const before = Date.now(), result = await command('claim', signal, job.key);
        save();
        if (!result.key || !(result.remainingMs > 0)) throw new Error('These tracks have expired.');
        if (signal.aborted) { revoke(result.key); signal.throwIfAborted(); }
        return { key: result.key, expires: before + Math.min(300000, result.remainingMs) };
      }
      update(status.state === 'exporting' ? 'encoding' : 'processing', status.progress, status.eta);
    } catch (error) {
      if (!(error instanceof TypeError) || ++missed > 4) throw error;
    }
    if (signal.aborted) throw signal.reason;
    await new Promise<void>(resolve => {
      const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
      const timer = setTimeout(finish, 1400);
      signal.addEventListener('abort', finish, { once: true });
    });
  }
  throw signal.reason;
}

export async function track(result: Ready, name: string, format: string, signal: AbortSignal) {
  if (Date.now() >= result.expires) throw new Error('These tracks have expired.');
  const response = await fetch(root + name + '.' + format, { headers: headers(result.key), cache: 'no-store', signal, redirect: 'error' });
  if (!response.ok) throw new Error('Could not load this track. Check the timer and try again.');
  return URL.createObjectURL(await response.blob());
}
