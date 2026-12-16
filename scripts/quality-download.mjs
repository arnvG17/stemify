// Download public model/reference assets only. User audio is never transmitted.
import { mkdir, readFile, writeFile, open, rename } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';

const folder = resolve('experiments/models/quality');
await mkdir(join(folder, 'checkpoints'), { recursive: true });
const manifestPath = join(folder, 'downloads.json');
let manifest = {};
try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch { /* First run. */ }
const digest = async path => {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  return hash.digest('hex');
};
async function download(url, relative, expectedPrefix) {
  const path = join(folder, relative);
  try {
    const actual = await digest(path);
    if ((manifest[relative]?.sha256 === actual || expectedPrefix && actual.startsWith(expectedPrefix))) {
      console.log('Verified existing ' + relative); return;
    }
  } catch { /* Missing or incomplete asset. */ }
  await mkdir(resolve(path, '..'), { recursive: true });
  const response = await fetch(url, { headers: { 'User-Agent': 'Audio-Lab-local-quality-test', 'Accept-Encoding': 'identity' } });
  if (!response.ok || !response.body) throw new Error('Download failed: ' + response.status + ' ' + url);
  // fetch transparently decompresses HTTP bodies; compressed Content-Length
  // must not be compared with the length of the decoded reference source.
  const encoding = response.headers.get('content-encoding');
  const expectedBytes = !encoding || encoding === 'identity' ? Number(response.headers.get('content-length')) || null : null;
  const file = await open(path + '.partial', 'w'), hash = createHash('sha256');
  let received = 0, last = 0;
  try {
    for await (const chunk of response.body) {
      await file.write(chunk); hash.update(chunk); received += chunk.length;
      if (Date.now() - last > 10_000) {
        console.log(relative + ': ' + (received / 1048576).toFixed(1) + ' MiB' + (expectedBytes ? ' / ' + (expectedBytes / 1048576).toFixed(1) : ''));
        last = Date.now();
      }
    }
  } finally { await file.close(); }
  const sha256 = hash.digest('hex');
  if (expectedBytes && received !== expectedBytes || expectedPrefix && !sha256.startsWith(expectedPrefix)) throw new Error('Asset integrity mismatch: ' + relative);
  await rename(path + '.partial', path);
  manifest[relative] = { url, bytes: received, sha256, expectedHashPrefix: expectedPrefix ?? null };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log('Downloaded ' + relative + ' SHA-256 ' + sha256);
}

const only = process.argv[2] ?? 'all';
if (only === 'all' || only === 'demucs') {
  for (const name of ['955717e8-8726e21a.th', 'f7e0c4bc-ba3fe64a.th', 'd12395a8-e57c48e6.th', '92cfc3b6-ef3bcb9c.th', '04573f0d-f3cf25b2.th']) {
    await download('https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/' + name, 'checkpoints/' + name, name.split('-')[1].slice(0, 8));
  }
}
if (only === 'all' || only === 'roformer') {
  const response = await fetch('https://api.github.com/repos/ZFTurbo/Music-Source-Separation-Training/commits/main', { headers: { 'User-Agent': 'Audio-Lab-local-quality-test' } });
  if (!response.ok) throw new Error('Cannot pin reference-code revision: ' + response.status);
  const revision = manifest.referenceRevision ?? (await response.json()).sha;
  manifest.referenceRevision = revision;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  for (const path of ['models/bs_roformer/bs_roformer.py', 'models/bs_roformer/attend.py', 'LICENSE']) {
    await download('https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/' + revision + '/' + path, 'reference-code/' + path);
  }
  await download('https://raw.githubusercontent.com/TRvlvr/application_data/main/mdx_model_data/mdx_c_configs/model_bs_roformer_ep_317_sdr_12.9755.yaml', 'model_bs_roformer_ep_317_sdr_12.9755.yaml');
  await download('https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/model_bs_roformer_ep_317_sdr_12.9755.ckpt', 'model_bs_roformer_ep_317_sdr_12.9755.ckpt');
}
