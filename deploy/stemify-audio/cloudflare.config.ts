import { defineConfig } from 'cf/config';

// Earlier private Worker, kept disabled. The public stemify.arnv.in site now
// uses the separate Pages project; publish it with scripts/deploy-pages.mjs.
export default defineConfig({
  accountId: 'c684f1b0cb407b11feb11285da2eeaca',
  worker: {
    name: 'stemify-audio',
    compatibilityDate: '2026-12-15',
    // Do not publish this deployment at the account's kriv.workers.dev address.
    workersDev: false,
    previewUrls: false,
  },
});
