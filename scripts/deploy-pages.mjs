// Pages' Direct Upload API, using the same upload-token/assets/manifest protocol
// as Cloudflare's uploader. Credentials remain in memory and are never printed.
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const buildOutput = '.cloudflare/output/v1/workers/default/assets';
const directory = join(root, buildOutput);
const account = 'c684f1b0cb407b11feb11285da2eeaca';
const project = 'stemify-audio';
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript',
  '.mjs': 'application/javascript', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip', '.json': 'application/json' };
const files = [];
async function walk(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || entry.name.startsWith('.')) throw new Error('Unexpected private or linked build asset.');
    const path = join(folder, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (!['_headers', '_redirects'].includes(entry.name)) {
      if (entry.name === '_worker.js') throw new Error('The Pages proxy must come from its reviewed source file.');
      const size = (await stat(path)).size;
      if (size > 25 * 1024 ** 2) throw new Error(`Asset exceeds Pages limit: ${relative(directory, path)}`);
      const bytes = await readFile(path), contentType = mime[extname(path)] || 'application/octet-stream';
      const hash = createHash('sha256').update(bytes).update(contentType).digest('hex').slice(0, 32);
      files.push({ path, size, hash, contentType, name: '/' + relative(directory, path).replaceAll('\\', '/') });
    }
  }
}
await walk(directory);
if (!files.some(file => file.name === '/index.html') || files.length > 20000) throw new Error('Invalid static build.');
console.log(JSON.stringify({ project, files: files.length, totalBytes: files.reduce((sum, file) => sum + file.size, 0), dryRun: process.argv.includes('--dry-run') }));
const worker = await readFile(join(root, 'deploy/stemify-audio/pages-worker.mjs'));
if (process.argv.includes('--dry-run')) process.exit(0);

let token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  const profile = process.env.CLOUDFLARE_AUTH_PROFILE || 'default';
  if (!/^[a-zA-Z0-9_-]+$/.test(profile)) throw new Error('Invalid Cloudflare profile name.');
  const configPath = join(process.env.APPDATA, 'xdg.config', 'cloudflare', 'config', `${profile}.json`);
  const login = JSON.parse(await readFile(configPath, 'utf8'));
  if (new Date(login.expiration_time).getTime() <= Date.now()) throw new Error('Refresh Cloudflare login with cf auth whoami, then retry.');
  token = login.oauth_token;
}
if (!token) throw new Error('Cloudflare sign-in is required.');
const base = `https://api.cloudflare.com/client/v4`;
async function api(path, auth, init = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(base + path, { ...init, headers: { Authorization: `Bearer ${auth}`, ...init.headers }, signal: AbortSignal.timeout(180000) });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.success !== false) return body.result;
    if (response.status >= 500 && attempt < 2) { await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1))); continue; }
    throw new Error(`Cloudflare ${response.status}: ${(body?.errors || []).map(error => error.message).join('; ') || 'request failed'}`);
  }
}
const projectPath = `/accounts/${account}/pages/projects/${project}`;
// Use the existing project's actual production branch; a direct upload to
// any other branch succeeds but only creates a preview URL.
const projectBefore = await api(projectPath, token);
const productionBranch = projectBefore.production_branch;
if (!productionBranch) throw new Error('Pages project has no configured production branch.');
console.log(JSON.stringify({ productionBranch, previousProduction: projectBefore.canonical_deployment?.id, domains: projectBefore.domains }));
const { jwt } = await api(projectPath + '/upload-token', token);
const json = value => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
const missing = new Set(await api('/pages/assets/check-missing', jwt, json({ hashes: files.map(file => file.hash) })));
let batch = [], batchBytes = 0, uploaded = 0;
async function flush() {
  if (!batch.length) return;
  const payload = [];
  for (const file of batch) payload.push({ key: file.hash, value: (await readFile(file.path)).toString('base64'), metadata: { contentType: file.contentType }, base64: true });
  await api('/pages/assets/upload', jwt, json(payload));
  uploaded += batch.length;
  console.log(`Uploaded ${uploaded} of ${missing.size} changed assets.`);
  batch = []; batchBytes = 0;
}
for (const file of files.filter(file => missing.has(file.hash))) {
  if (batchBytes + file.size > 16 * 1024 ** 2) await flush();
  batch.push(file); batchBytes += file.size;
}
await flush();
await api('/pages/assets/upsert-hashes', jwt, json({ hashes: files.map(file => file.hash) }));
const form = new FormData();
form.set('manifest', JSON.stringify(Object.fromEntries(files.map(file => [file.name, file.hash]))));
form.set('branch', productionBranch);
const revision = process.env.GITHUB_SHA;
if (revision && /^[a-f0-9]{40}$/.test(revision)) form.set('commit_hash', revision);
form.set('commit_message', revision ? 'Publish Stemify ' + revision.slice(0, 7) : 'Publish Stemify with the shared YouTube backend');
form.set('commit_dirty', revision ? 'false' : 'true');
form.set('pages_build_output_dir', buildOutput);
form.set('_worker.js', new Blob([worker], { type: 'application/javascript+module' }), '_worker.js');
for (const name of ['_headers', '_redirects']) {
  try { form.set(name, new Blob([await readFile(join(directory, name))]), name); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const deployment = await api(projectPath + '/deployments', token, { method: 'POST', body: form });
console.log(JSON.stringify({ deploymentId: deployment.id, url: deployment.url, environment: deployment.environment, status: deployment.latest_stage?.status, project }));
if (deployment.environment && deployment.environment !== 'production') throw new Error('Pages created a preview, not a production deployment.');
// Direct uploads are asynchronous. Do not report success until the production
// alias has been moved to this exact deployment.
let confirmed = false;
for (let attempt = 0; attempt < 30; attempt++) {
  const current = await api(projectPath + '/deployments/' + deployment.id, token);
  if (['failure', 'canceled'].includes(current.latest_stage?.status)) throw new Error('Pages deployment failed: ' + current.latest_stage?.status);
  const projectNow = await api(projectPath, token);
  if (projectNow.canonical_deployment?.id === deployment.id && current.environment === 'production' && current.latest_stage?.status === 'success') {
    console.log(JSON.stringify({ productionDeployment: deployment.id, url: current.url, aliases: current.aliases, status: current.latest_stage?.status }));
    confirmed = true;
    break;
  }
  await new Promise(resolve => setTimeout(resolve, 5000));
}
if (!confirmed) throw new Error('Pages upload completed but its production alias did not confirm the new deployment.');
