import { Sandbox } from '@vercel/sandbox';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';

export const maxDuration = 180;
export default async function launch(req, res) {
  const token = process.env.STEMIFY_LAUNCH_SECRET;
  const actual = Buffer.from(req.headers.authorization || ''), expected = Buffer.from('Bearer ' + token);
  res.setHeader('Cache-Control', 'no-store');
  if (!token || req.method !== 'POST' || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return res.status(403).end();
  const { name, secret, bytes, stop } = req.body;
  if (!/^stemify-[a-f0-9-]{36}$/.test(name)) return res.status(400).end();
  if (stop) {
    const box = await Sandbox.get({ name });
    await box.stop();
    return res.status(204).end();
  }
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > 64000000 || !secret) return res.status(400).end();
  const box = await Sandbox.create({ name, persistent: false, timeout: 25 * 60000, ports: [8000], resources: { vcpus: 2 } });
  try {
    await box.writeFiles([
      { path: 'serve.py', content: await readFile(new URL('../serve.py', import.meta.url)) },
      { path: 'separate.py', content: await readFile(new URL('../separate.py', import.meta.url)) },
    ]);
    const setup = await box.runCommand('uv', ['venv', '--python', '3.12', '.venv']);
    if (setup.exitCode) throw Error('Environment failed');
    const install = await box.runCommand('uv', ['pip', 'install', '--python', '.venv/bin/python',
      'numpy==2.3.5', 'onnxruntime==1.23.2', 'imageio-ffmpeg==0.6.0']);
    if (install.exitCode) throw Error('Install failed');
    await box.runCommand({ cmd: '.venv/bin/python', args: ['serve.py'], detached: true,
      env: { STEMIFY_JOB_SECRET: secret, STEMIFY_UPLOAD_BYTES: String(bytes) } });
    const origin = box.domain(8000);
    for (let i = 0; i < 45; i++) {
      const response = await fetch(origin + '/status', { headers: { Authorization: 'Bearer ' + secret },
        redirect: 'error', signal: AbortSignal.timeout(3000) }).catch(() => null);
      if (response?.ok && (await response.json()).state === 'waiting') return res.json({ origin });
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw Error('Private processor did not start');
  } catch {
    await box.stop();
    res.status(503).end();
  }
}
