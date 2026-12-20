import { createHash } from 'node:crypto';
import { mkdir, open, rename, unlink, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MODELS, modelUrl } from '../src/models/registry.ts';
const kind = process.argv[2] || 'stems';
if (kind !== 'stems' && kind !== 'vocals') throw new Error('Choose stems or vocals.');
const model = MODELS[kind];
const folder = resolve(import.meta.dirname, '../experiments/models');
const target = resolve(folder, model.file), partial = `${target}.partial`;
await mkdir(folder, { recursive: true });
try {
  if (createHash('sha256').update(await readFile(target)).digest('hex') === model.sha256) {
    console.log('The pinned model is already present and verified.'); process.exit(0);
  }
} catch { /* Download a missing file. */ }
const response = await fetch(modelUrl(model));
if (!response.ok || !response.body) throw new Error(`Download unavailable: HTTP ${response.status}`);
const file = await open(partial, 'w'), hash = createHash('sha256');
let received = 0, last = 0;
try {
  for await (const chunk of response.body) {
    received += chunk.length;
    if (received > model.bytes) throw new Error('Download exceeded the pinned size.');
    hash.update(chunk); await file.write(chunk);
    if (Date.now() - last > 1500) { console.log(`${(received / 1048576).toFixed(1)} / ${(model.bytes / 1048576).toFixed(1)} MiB`); last = Date.now(); }
  }
  if (received !== model.bytes || hash.digest('hex') !== model.sha256) throw new Error('Model integrity check failed.');
  await file.close(); await rename(partial, target);
  console.log(`Verified ${model.file}. Ready for local separation tests.`);
} catch (error) { await file.close().catch(() => {}); await unlink(partial).catch(() => {}); throw error; }
