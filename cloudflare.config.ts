import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  accountId: 'c684f1b0cb407b11feb11285da2eeaca',
  worker: {
    name: 'stemify',
    entrypoint: './server/worker.ts',
    compatibilityDate: '2026-12-15',
    workersDev: true,
    env: {
      ASSETS: bindings.assets(),
      YOUTUBE_LIMIT: bindings.rateLimit({ namespace: '1001', simple: { limit: 6, period: 60 } }),
    },
    assets: { runWorkerFirst: ['/', '/index.html', '/explain', '/explain.html', '/studio', '/api/phone/*', '/api/youtube', '/api/youtube/*'] },
    observability: { enabled: true, traces: { enabled: true, headSamplingRate: 0.01 } },
  },
});
