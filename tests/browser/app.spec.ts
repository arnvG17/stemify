import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { separationFixture, song } from './fixtures';

test('opens directly into the dark single-song studio and remains usable at every viewport', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pull your mix apart.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Stem mixer demo' })).toBeVisible();
  await page.getByRole('button', { name: 'Open Studio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Stem splitter.' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Paste YouTube link' })).toBeVisible();
  await expect(page.getByLabel('Choose audio file')).not.toHaveAttribute('multiple');
  await expect(page.getByText(/processing queue|export batch|choose batch output folder/i)).toHaveCount(0);
  for (const width of [390, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1080 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await expect(page.locator('body')).toHaveCSS('font-family', /Satoshi/);
  await expect(page.locator('.file-hint')).toHaveCSS('font-family', /Satoshi/);
  await page.getByRole('button', { name: 'Model settings' }).click();
  await expect(page.getByRole('dialog')).toContainText('25% overlap');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page).toHaveURL(/\/explain$/);
  await expect(page.getByRole('heading', { name: 'How Stemify works.' })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('light mode has its own landing layout and preserves files through theme changes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  const heading = page.getByRole('heading', { name: 'Split a song. Keep what you want.' });
  await expect(heading).toBeVisible();
  await expect(heading.locator('em')).toHaveCSS('font-family', /Instrument Serif/);
  await expect(page.getByLabel('YouTube video link')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use a YouTube link' }).click();
  await expect(page.getByLabel('YouTube video link')).toBeVisible();
  for (const width of [320, 390, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(heading).toBeVisible();
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page).toHaveURL(/#stems$/);
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
});

test('creates four stems, downloads original stems, and renders the current stereo mix in WAV and MP3', async ({ page }) => {
  await separationFixture(page); await page.goto('/#stems');
  const input = song();
  await page.getByLabel('Choose audio file').setInputFiles(input);
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Stem mixer' })).toBeVisible();
  await expect(page.getByLabel('Vocals volume', { exact: true })).toHaveValue('100');
  await page.getByLabel('Vocals volume', { exact: true }).fill('50');
  await page.getByLabel('Drums volume', { exact: true }).fill('0');
  await page.getByLabel('Bass volume', { exact: true }).fill('25');
  const rawEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download Vocals', exact: true }).click();
  const raw = await rawEvent, rawBytes = await readFile((await raw.path())!);
  expect(raw.suggestedFilename()).toBe('Studio song - Vocals.wav');
  const index = 101;
  expect(rawBytes.readFloatLE(58 + index * 8)).toBeCloseTo(input.buffer.readFloatLE(58 + index * 8) * 0.25, 6);
  const mixEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download mix', exact: true }).click();
  const mix = await mixEvent, bytes = await readFile((await mix.path())!);
  expect(mix.suggestedFilename()).toBe('Studio song - Mix.wav');
  expect(bytes.readUInt16LE(20)).toBe(3); expect(bytes.readUInt32LE(46)).toBe(88200);
  for (const channel of [0, 1]) expect(bytes.readFloatLE(58 + index * 8 + channel * 4)).toBeCloseTo(input.buffer.readFloatLE(58 + index * 8 + channel * 4) * 0.325, 6);
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await page.getByLabel('Export format', { exact: true }).selectOption('mp3');
  const mp3Event = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download mix', exact: true }).click();
  const mp3 = await mp3Event, encoded = await readFile((await mp3.path())!);
  expect(mp3.suggestedFilename()).toBe('Studio song - Mix.mp3');
  const decoded = await page.evaluate(async bytes => {
    const context = new OfflineAudioContext(2, 1, 44100), buffer = await context.decodeAudioData(new Uint8Array(bytes).buffer);
    return { channels: buffer.numberOfChannels, duration: buffer.duration, rate: buffer.sampleRate, peak: Math.max(...buffer.getChannelData(0).subarray(1000, 2000)) };
  }, [...encoded]);
  expect(decoded.channels).toBe(2); expect(decoded.rate).toBe(44100); expect(decoded.duration).toBeGreaterThanOrEqual(2); expect(decoded.duration).toBeLessThan(2.15); expect(decoded.peak).toBeGreaterThan(0.05);
  for (const width of [390, 1440, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const slider = page.getByLabel('Other volume', { exact: true }); await slider.focus(); await page.keyboard.press('ArrowLeft'); await expect(slider).toHaveValue(String(100 - [390, 1440, 1920].indexOf(width) - 1));
  }
  await page.getByRole('button', { name: 'Clear audio', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Keep working', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Stem mixer' })).toBeVisible();
});

test('vocal remover starts with instrumental, supports solo/mute and both individual downloads', async ({ page }) => {
  await separationFixture(page); await page.goto('/#vocals');
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await page.getByRole('button', { name: 'Remove vocals', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mute Vocals' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Solo Vocals' }).click();
  await expect(page.getByRole('button', { name: 'Mute Vocals' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Solo Vocals' })).toHaveAttribute('aria-pressed', 'true');
  for (const stem of ['Vocals', 'Instrumental']) {
    const event = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download ' + stem, exact: true }).click();
    expect((await event).suggestedFilename()).toBe('Studio song - ' + stem + '.wav');
  }
  await page.getByRole('button', { name: 'Stem Splitter', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible(); await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('button', { name: 'Create stems', exact: true })).toBeVisible();
});

test('refreshes a short tempo preview automatically and exports the full original-rate track only after listening', async ({ page }) => {
  const transmissions: string[] = [];
  page.on('request', request => { if (['POST', 'PUT', 'PATCH'].includes(request.method())) transmissions.push(request.url()); });
  await page.goto('/#tempo');
  await page.getByLabel('Choose audio file').setInputFiles(song(65, 48000));
  await expect(page.getByLabel('Original BPM')).toBeEnabled({ timeout: 30000 });
  await page.getByLabel('Original BPM').fill('100'); await page.getByLabel('Target BPM').fill('125');
  await expect(page.getByRole('region', { name: 'Tempo preview' })).toHaveAttribute('data-sample-count', '2304000', { timeout: 30000 });
  const download = page.getByRole('button', { name: 'Download full track', exact: true });
  await expect(download).toBeDisabled();
  await page.getByRole('button', { name: 'Play audio', exact: true }).click(); await expect(download).toBeEnabled();
  await page.getByLabel('Target BPM').fill('120'); await expect(page.getByRole('button', { name: 'Pause audio' })).toHaveCount(0);
  await page.getByLabel('Target BPM').fill('125');
  await expect(page.getByRole('region', { name: 'Tempo preview' })).toHaveAttribute('data-sample-count', '2304000');
  await expect(download).toBeDisabled(); await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  const event = page.waitForEvent('download'); await download.click(); const output = await event, bytes = await readFile((await output.path())!);
  expect(bytes.readUInt32LE(24)).toBe(48000); expect(bytes.readUInt32LE(46)).toBe(2496000); expect(bytes.byteLength).toBe(58 + 2496000 * 8);
  expect(transmissions).toEqual([]);
});

test('tempo preserves pitch and pitch preserves tempo through the real WASM kernel', async ({ page }) => {
  await page.goto('/#tempo');
  const outputs = await page.evaluate(async () => {
    const path = '/src/dsp/stretch.ts', { stretchAudio } = await import(path);
    const rate = 44100, tone = Float32Array.from({ length: rate * 4 }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 440 * i / rate)), reports = [];
    for (const [targetBpm, semitones] of [[125, 0], [100, 12], [75, -5]]) {
      const [output] = await stretchAudio([tone, tone.slice()], rate, { sourceBpm: 100, targetBpm, semitones, backend: 'auto', overlap: 0.25 }, () => {});
      let crossings = 0; for (let i = rate; i < rate * 2 - 1; i++) if (output[i] <= 0 && output[i + 1] > 0) crossings++;
      reports.push({ samples: output.length, crossings, targetBpm, semitones, finite: output.every(Number.isFinite) });
    } return reports;
  });
  for (const output of outputs) { expect(output.samples).toBe(Math.round(4 * 44100 * 100 / output.targetBpm)); expect(output.finite).toBe(true); expect(Math.abs(output.crossings - 440 * 2 ** (output.semitones / 12))).toBeLessThan(2); }
});

test('reports invalid input next to the active action', async ({ page }) => {
  await page.goto('/#stems'); await page.getByLabel('Choose audio file').setInputFiles({ name: 'broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('not a WAV') });
  await page.getByRole('button', { name: 'Create stems', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('metadata');
});

test('selects conservative CPU processing without downloading a model during the device check', async ({ page }) => {
  const modelRequests: string[] = []; page.on('request', request => { if (request.url().includes('huggingface.co/') || request.url().includes('/__models/')) modelRequests.push(request.url()); });
  await page.goto('/#stems');
  const plan = await page.evaluate(async () => {
    Object.defineProperty(navigator, 'gpu', { configurable: true, value: { requestAdapter: async () => null } });
    const path = '/src/core/device.ts';
    const { planDevice } = await import(path);
    return planDevice({ mobile: true, memoryGiB: 4, cores: 8, gpu: false });
  }); expect(plan).toMatchObject({ backend: 'wasm', lowMemory: true, maxDuration: 600 }); expect(modelRequests).toEqual([]);
});

test('shows a distinct demo on each tool page and returns to the hero', async ({ page }) => {
  for (const [tool, label] of [['stems', 'Stem mixer demo'], ['vocals', 'Stem mixer demo'], ['tempo', 'BPM and key demo']]) {
    await page.goto('/#' + tool);
    await expect(page.getByRole('region', { name: label })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('link', { name: 'stemify' }).click();
  await expect(page.getByRole('heading', { name: 'Pull your mix apart.' })).toBeVisible();
});

test('upload card selects and removes real files, while inertial scrolling respects reduced motion', async ({ page }) => {
  await page.goto('/#stems');
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await page.getByRole('button', { name: 'Remove selected audio' }).click();
  await expect(page.getByRole('button', { name: 'Browse files', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 600 });
  await page.mouse.move(180, 400); await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(20);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).not.toHaveClass(/lenis/);
});

test('opens and reloads the explainer, preserves studio audio, and supports mobile navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#stems');
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await page.getByRole('link', { name: 'YouTube downloads', exact: true }).click();
  await expect(page).toHaveURL(/\/explain#youtube$/);
  await expect(page.getByRole('heading', { name: 'MP3', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'MP4', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Stemify' }).click();
  await expect(page).toHaveURL(/#stems$/);
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await page.goBack();
  await expect(page).toHaveURL(/\/explain#youtube$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Where YouTube downloads come from' })).toBeInViewport();
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/');
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page).toHaveURL(/\/explain$/);
});

test('hero uses the compact reference layout with functional isolation, link import and file selection', async ({ page }) => {
  await page.route('**/api/youtube/import', route => route.fulfill({ status: 503, json: { error: 'YouTube import is temporarily unavailable.' } }));
  await page.goto('/#home');
  await expect(page.getByRole('navigation', { name: 'Landing navigation' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Audio tools' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview Vocal Isolation' }).click();
  await expect(page.locator('.hero-preview>header')).toContainText('Vocal isolated');
  await expect(page.getByRole('button', { name: 'Show All Stems' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Load Link', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(page.getByRole('link', { name: 'Connect helper' })).toHaveCount(0);
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page).toHaveURL(/#stems$/);
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
});
