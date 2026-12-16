import { defineConfig } from 'cf/config';

// Publish the on-device application to the existing static Worker. Keep this
// separate from the YouTube API deployment in the root config. This assets-only
// configuration omits link imports; use the root `npm run deploy` for both.
// From this directory: ../../node_modules/.bin/cf deploy ../../dist
export default defineConfig({
  accountId: 'c684f1b0cb407b11feb11285da2eeaca',
  worker: {
    name: 'stemify',
    compatibilityDate: '2026-12-15',
  },
});
