// Optional live provider check. No cookies, credentials or access bypasses.
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const base = process.env.AUDIO_LAB_BASE_URL || 'https://stemify.kriv.workers.dev/';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 4 });
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
  });
  const page = await context.newPage(), errors = [];
  let providerRequests = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/youtube/import') providerRequests++; });
  await page.goto(base + '#home');
  await page.getByLabel('YouTube video link').fill(process.argv[2] || 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  const receiving = page.waitForEvent('download', { timeout: 240_000 });
  await page.getByRole('button', { name: 'Download MP3', exact: true }).click();
  const outcome = await Promise.race([
    receiving.then(download => ({ download })),
    page.locator('.youtube-error').waitFor({ timeout: 240_000 }).then(async () => ({ error: await page.locator('.youtube-error').innerText() })),
  ]);
  if (outcome.error) {
    await writeFile('experiments/results/youtube-download-live.json', JSON.stringify({ base, error: outcome.error, downloaded: false, providerRequests, errors, physicalPhone: false }, null, 2));
    throw new Error(outcome.error);
  }
  const bytes = await readFile(await outcome.download.path());
  await page.getByRole('button', { name: 'Load Link', exact: true }).click();
  await page.getByRole('region', { name: 'Device processing check' }).getByText('10 minutes', { exact: true }).waitFor();
  const original = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original audio', exact: true }).click();
  if (!bytes.equals(await readFile(await (await original).path()))) throw new Error('The original audio changed.');
  if (providerRequests !== 1) throw new Error('The source was fetched more than once.');
  const report = { base, filename: outcome.download.suggestedFilename(), bytes: bytes.length, providerRequests, phoneLimitSeconds: 600, errors, physicalPhone: false };
  await writeFile('experiments/results/youtube-download-live.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length) throw new Error('The page reported an error.');
} finally { await browser.close(); }
