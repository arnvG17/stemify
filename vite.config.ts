import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Connect } from 'vite';

const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [cloudflare(), react(), {
    name: 'audio-lab-local-runtimes',
    configureServer(server) { server.middlewares.use(testModelMiddleware); server.middlewares.use(runtimeMiddleware); },
    configurePreviewServer(server) {
      const csp = readFileSync('public/_headers', 'utf8').split(/\r?\n/).find(line => line.trim().startsWith('Content-Security-Policy:'))?.trim().slice('Content-Security-Policy:'.length).trim();
      server.middlewares.use((_req, res, next) => { if (csp) res.setHeader('Content-Security-Policy', csp); next(); });
      server.middlewares.use(runtimeMiddleware);
    },
  }],
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'browser', 'module', 'development|production'] },
  optimizeDeps: { exclude: ['onnxruntime-web', 'essentia.js', 'signalsmith-stretch'] },
  worker: { format: 'es' },
  server: { headers, port: 5173, strictPort: true },
  preview: { headers, port: 4173, strictPort: true },
  environments: {
    client: { build: { rolldownOptions: { input: { index: resolve('index.html'), studio: resolve('studio.html'), library: resolve('library.html'), transfer: resolve('transfer.html'), insights: resolve('insights.html'), explain: resolve('explain.html') } } } },
  },
  build: {    target: 'es2022',
    rolldownOptions: { output: { codeSplitting: { groups: [
      // Load format parsers with their caller, so a later audio import never
      // requests an obsolete lazy parser chunk after the site is redeployed.
      { name: 'audio-metadata', test: /[\\/]node_modules[\\/]music-metadata[\\/]/ },
    ] } } },
  },
});

const runtimeMiddleware: Connect.NextHandleFunction = (req, res, next) => {
  const path = req.url?.split('?')[0];
  if (!path?.startsWith('/runtime/')) return next();
  const filename = path.slice('/runtime/'.length);
  if (!/^[\w.-]+$/.test(filename)) return next();
  const base = resolve('public/runtime'), target = resolve(base, filename);
  if (!target.startsWith(base + sep) || !existsSync(target)) return next();
  res.setHeader('Content-Type', filename.endsWith('.br') || filename.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
  if (filename.endsWith('.br')) res.setHeader('Content-Encoding', 'br');
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  createReadStream(target).pipe(res);
};

// Local development only. Explicit model whitelist; never accepts audio or
// arbitrary filesystem paths. These assets are excluded from production builds.
const testModelMiddleware: Connect.NextHandleFunction = (req, res, next) => {
  const path = req.url?.split('?')[0];
  if (!path?.startsWith('/__models/')) return next();
  const assets: Record<string, string> = {
    e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077: 'htdemucs_embedded.onnx',
    ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b: 'Kim_Vocal_2.onnx',
    d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a: 'htdemucs_fp16weights.onnx',
  };
  const filename = assets[path.slice('/__models/'.length)];
  const target = filename ? resolve('experiments/models', filename) : undefined;
  if (!target || !existsSync(target) || !['GET', 'HEAD'].includes(req.method ?? '')) { res.statusCode = 404; res.end(); return; }
  res.setHeader('Content-Type', 'application/octet-stream');
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  if (req.method === 'HEAD') res.end(); else createReadStream(target).pipe(res);
};
