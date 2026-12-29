import { devices, expect, test } from '@playwright/test';
import { MOBILE_VOCALS_MODEL, modelUrl } from '../../src/models/registry';

test.use({ ...devices['Pixel 7'], defaultBrowserType: 'chromium' });

test('shows a mobile model download failure, keeps the song, and cancels a retry', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 2 });
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: () => { throw new Error('Unexpected mobile GPU probe'); } } });
  });
  let requests = 0;
  let unblock = () => {};
  const pending = new Promise<void>(resolve => { unblock = resolve; });
  await page.route(url => url.pathname === `/__models/${MOBILE_VOCALS_MODEL.sha256}` || url.href === modelUrl(MOBILE_VOCALS_MODEL), async route => {
    if (route.request().method() === 'HEAD') { await route.fulfill({ status: 200 }); return; }
    requests++;
    if (requests > 1) await pending;
    await route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } }).catch(() => {});
  });
  const heavyRequests: string[] = [];
  page.on('request', request => {
    if (/htdemucs|e5e425c|asyncify/i.test(request.url())) heavyRequests.push(request.url());
  });

  try {
    await page.goto('/#vocals');
    await expect(page.getByLabel('Processing mode')).toHaveCount(0);
    await page.getByLabel('Choose audio file', { exact: true }).setInputFiles('tests/fixtures/tone.mp3');
    const remove = page.getByRole('button', { name: 'Remove vocals', exact: true });
    await remove.click();
    await expect(page.getByRole('alert')).toContainText('Model download unavailable (503)');
    await expect(page.locator('.uploaded-audio')).toContainText('tone.mp3');
    await remove.click();
    await expect(page.getByRole('status', { name: 'Processing status' })).toContainText('Downloading Open-Unmix');
    await expect.poll(() => requests).toBe(2);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(remove).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('.uploaded-audio')).toContainText('tone.mp3');
    expect(heavyRequests).toEqual([]);
  } finally { unblock(); }
});

test('automatically selects 44.1 kHz Spleeter on a phone with 4 GiB', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 4 }));
  await page.route(/\/(?:src\/workers\/mobile-vocals\.worker\.ts|assets\/mobile-vocals\.worker-[\w-]+\.js)(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', headers: { 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin' }, body: `
    self.onmessage = ({ data }) => {
      const tracks = ['Vocals', 'Instrumental'].map(name => ({ name, channels: data.channels, peaks: new Float32Array(2) }));
      self.postMessage({ type: 'result', id: data.id, tracks, sampleRate: data.sampleRate, metrics: {
        stronger: !!data.stronger, profile: data.vocalModel, elapsedMs: 1, inferenceMs: 1, loadMs: 0, segments: 1, engine: 'CPU'
      } });
    };
  ` }));
  await page.goto('/#vocals');
  await expect(page.getByLabel('Vocal model', { exact: true })).toHaveCount(0);
  await page.getByLabel('Choose audio file', { exact: true }).setInputFiles('tests/fixtures/tone.mp3');
  const remove = page.getByRole('button', { name: 'Remove vocals', exact: true });
  const mixer = page.getByRole('region', { name: 'Stem mixer' });
  await remove.click();
  await expect(mixer).toHaveAttribute('data-metrics', /"profile":"spleeter"/);
  await expect(mixer).toHaveAttribute('data-sample-rate', '44100');
  await expect(page.getByText('Balanced reduction')).toBeVisible();
  const mute = page.getByRole('button', { name: 'Mute Vocals' });
  await page.getByRole('button', { name: 'Original', exact: true }).tap();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Your mix', exact: true }).tap();
  await page.getByRole('button', { name: 'Try stronger' }).tap();
  await page.getByRole('button', { name: 'Discard changes' }).tap();
  await expect(page.getByText('Stronger reduction')).toBeVisible();
  await page.getByRole('button', { name: 'Instrumental WAV', exact: true }).tap();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save WAV', exact: true }).tap();
  expect((await saving).suggestedFilename()).toBe('tone - Instrumental.wav');
  await page.getByRole('button', { name: 'Both WAVs in ZIP' }).tap();
  const packing = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save ZIP', exact: true }).tap();
  const zip = await packing;
  expect(zip.suggestedFilename()).toBe('tone - stems.zip');
  const { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } = await import('@zip.js/zip.js');
  const { readFile } = await import('node:fs/promises');
  const reader = new ZipReader(new Uint8ArrayReader(await readFile((await zip.path())!)));
  const entries = await reader.getEntries();
  expect(entries.map(entry => entry.filename)).toEqual(['tone - Vocals.wav', 'tone - Instrumental.wav']);
  for (const entry of entries) {
    if (entry.directory) throw new Error('Expected a WAV');
    const data = await entry.getData(new Uint8ArrayWriter(), { checkSignature: true });
    expect(Buffer.from(data).readUInt32LE(24)).toBe(44100);
  }
  await reader.close();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
