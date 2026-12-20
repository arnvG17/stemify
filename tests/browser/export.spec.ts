import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('MP3 resamples to 44.1 kHz and protects an over-range stereo signal with one shared gain', async ({ page }) => {
  test.skip(process.env.STEMIFY_TEST_PREVIEW === '1', 'Imports development-only TypeScript modules.');
  await page.goto('/');
  const event = page.waitForEvent('download');
  await page.evaluate(async () => {
    const path = '/src/export/download.ts', { exportAudio, prepareDownload } = await import(path);
    const rate = 48000, left = Float32Array.from({ length: rate }, (_, i) => 2 * Math.sin(2 * Math.PI * 440 * i / rate));
    const result = { id: 'export-fixture', name: 'peak.wav', sampleRate: rate, duration: 1, tracks: [{ name: 'Mix', channels: [left, Float32Array.from(left, value => value / 4)], peaks: new Float32Array() }], metrics: { elapsedMs: 0, inferenceMs: 0, loadMs: 0, segments: 0, engine: 'fixture' } };
    const target = await prepareDownload('Peak test', 'mp3', 0);
    await exportAudio(result, [1], 'mp3', target, new AbortController().signal, () => {});
  });
  const download = await event, bytes = await readFile((await download.path())!);
  const decoded = await page.evaluate(async bytes => {
    const context = new OfflineAudioContext(2, 1, 44100), buffer = await context.decodeAudioData(new Uint8Array(bytes).buffer);
    const peaks = [0, 1].map(channel => { let peak = 0; const samples = buffer.getChannelData(channel); for (let i = 4410; i < 22050; i++) peak = Math.max(peak, Math.abs(samples[i])); return peak; });
    return { peaks, rate: buffer.sampleRate, duration: buffer.duration };
  }, [...bytes]);
  expect(decoded.rate).toBe(44100); expect(decoded.duration).toBeGreaterThanOrEqual(1); expect(decoded.duration).toBeLessThan(1.15);
  expect(decoded.peaks[0]).toBeGreaterThan(0.9); expect(decoded.peaks[0]).toBeLessThan(1.1); expect(decoded.peaks[0] / decoded.peaks[1]).toBeCloseTo(4, 1);
});

test('cancelling chunked encoding cannot trigger a late download', async ({ page }) => {
  test.skip(process.env.STEMIFY_TEST_PREVIEW === '1', 'Imports development-only TypeScript modules.');
  await page.goto('/');
  const downloads: string[] = []; page.on('download', download => downloads.push(download.suggestedFilename()));
  const aborted = await page.evaluate(async () => {
    const path = '/src/export/download.ts', { exportAudio, prepareDownload } = await import(path);
    const channels = [new Float32Array(44100 * 4), new Float32Array(44100 * 4)];
    const result = { id: 'cancel', name: 'cancel.wav', sampleRate: 44100, duration: 4, tracks: [{ name: 'Mix', channels, peaks: new Float32Array() }], metrics: { elapsedMs: 0, inferenceMs: 0, loadMs: 0, segments: 0, engine: 'fixture' } };
    const target = await prepareDownload('Cancelled audio', 'wav', 0), controller = new AbortController();
    try { await exportAudio(result, [1], 'wav', target, controller.signal, () => controller.abort()); return false; } catch (error) { return error instanceof DOMException && error.name === 'AbortError'; }
  });
  expect(aborted).toBe(true); expect(downloads).toEqual([]);
});
