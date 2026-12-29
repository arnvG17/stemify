import { afterEach, expect, it, vi } from 'vitest';
import { isMobileDevice } from '../src/core/device';
import { phoneChoice, rememberSpeed, timeTarget } from '../src/core/phone';
import { access, capacity } from '../deploy/phone/limits.mjs';
import { checkpoints } from '../src/inference/checkpoints';

const info = { sourceRate: 44100, duration: 170, count: 2, bytes: 5_000_000, maxDuration: 600 };
const device = { mobile: true, memoryGiB: 8, cores: 8, gpu: true };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('keeps Windows touchscreen laptops local even with a coarse pointer', () => {
  vi.stubGlobal('navigator', { userAgent: 'Windows NT 10.0', platform: 'Win32', maxTouchPoints: 10 });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(isMobileDevice()).toBe(false);
});
it('budgets the entire recording including playback and decoder scratch', () => {
  expect(timeTarget(90)).toBe(300);
  expect(timeTarget(420)).toBe(420);
  expect(phoneChoice(device, info, 'auto', false).model).toBe('spleeter');
  expect(phoneChoice(device, info, 'auto', true).model).toBe('open-unmix-clean');
  expect(phoneChoice({ ...device, memoryGiB: 1 }, info, 'auto', false).allowed).toBe(false);
  expect(phoneChoice({ ...device, memoryGiB: 2 }, info, 'auto', false).allowed).toBe(true);
  expect(phoneChoice({ ...device, memoryGiB: 2 }, { ...info, bytes: 280_000_000 }, 'auto', false).allowed).toBe(false);
  expect(phoneChoice(device, { ...info, duration: 600 }, 'auto', false).allowed).toBe(true);
});
it('prefers a measured fast local model and flags slow phones before decoding', () => {
  const map = new Map();
  vi.stubGlobal('localStorage', { getItem: map.get.bind(map), setItem: map.set.bind(map) });
  rememberSpeed('spleeter', 2);
  expect(phoneChoice(device, info, 'auto', false)).toMatchObject({ model: 'open-unmix-clean', reason: '' });
  rememberSpeed('open-unmix-clean', 2);
  expect(phoneChoice(device, info, 'auto', false).reason).toContain('longer');
  expect(phoneChoice(device, { ...info, duration: 40 }, 'auto', false).reason).toBe('');
});
it('only restores authenticated same-song sections in the original session', async () => {
  const map = new Map<string, Response>();
  vi.stubGlobal('location', { origin: 'https://studio.invalid' });
  vi.stubGlobal('caches', { open: async () => ({ match: async (url: string) => map.get(url)?.clone(),
    put: async (url: string, value: Response) => map.set(url, value) }) });
  const key = crypto.randomUUID();
  const predict = vi.fn(async () => [new Float32Array([1, 2])]);
  const run = async (id: string, sample: number) => (await checkpoints(id, [new Float32Array([sample, 0])]))!('pass1', 2, predict);
  expect((await run(key, 1)).restored).toBe(false);
  expect((await run(key, 1)).restored).toBe(true);
  expect((await run(key, 0)).restored).toBe(false);
  expect((await run(crypto.randomUUID(), 1)).restored).toBe(false);
  expect(predict).toHaveBeenCalledTimes(3);
});
it('shares three active jobs and denies additional work before upload', () => {
  const now = Date.now();
  expect(capacity([{}, {}], [], 100, 300, now)).toBe(200);
  expect(capacity([{}, {}, {}], [], 100, 300, now)).toBe(409);
  expect(capacity([{}, {}, { ready: true }], [], 100, 300, now)).toBe(200);
  expect(capacity([], Array(5).fill(now), 100, 300, now)).toBe(429);
  expect(capacity([], [], 100, 601, now)).toBe(413);
});
it('permits one claim, denies replay and expires all tracks independently of cleanup', () => {
  const job = { ready: true, sent: true, expires: 300000, claimed: false };
  expect(access(job, 'POST', 'claim', 100)).toBe(true);
  expect(access(job, 'GET', 'Vocals.mp3', 100)).toBe(false);
  job.claimed = true;
  expect(access(job, 'POST', 'claim', 100)).toBe(false);
  expect(access(job, 'GET', 'Vocals.mp3', 299999)).toBe(true);
  expect(access(job, 'GET', 'Instrumental.wav', 299999)).toBe(true);
  expect(access(job, 'GET', 'Instrumental.wav', 300000)).toBe(false);
});
