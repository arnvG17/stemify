import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { separationFixture, song } from './fixtures';
import { videoLookupFixture } from './video-fixture';

test('opens Karaoke BGM as the first studio tab and remains usable at every viewport', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Split a song. Keep what you want.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Stem mixer demo' })).toHaveCount(0);
  const walkthrough = page.getByRole('region', { name: 'Karaoke walkthrough' });
  const video = walkthrough.locator('video');
  const bezel = walkthrough.locator('.bezel');
  await expect(video).toHaveAttribute('loop', '');
  await expect(walkthrough.getByRole('button')).toHaveCount(0);
  expect(await video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBe(0);
  expect(await bezel.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).isIdentity)).toBe(false);
  await expect(page.locator('html')).toHaveClass(/\blenis\b/);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(800, 700);
  await page.mouse.wheel(0, 420);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(12);
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await expect.poll(() => bezel.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).isIdentity)).toBe(true);
  const offsets = await page.evaluate(() => {
    const vertical = (selector: string, pseudo?: string) => new DOMMatrixReadOnly(getComputedStyle(document.querySelector(selector)!, pseudo).transform).m42;
    return { copy: vertical('.hero-content'), player: vertical('.hero-walkthrough'), grooves: vertical('.hero-depth', '::before') };
  });
  expect(offsets.copy).toBeGreaterThan(0);
  expect(offsets.player).toBeGreaterThan(offsets.copy);
  expect(offsets.grooves).toBeGreaterThan(offsets.player);
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).muted)).toBe(true);
  expect(await video.evaluate(element => (element as HTMLVideoElement).controls)).toBe(false);
  // Seek close to the end and verify the video recurs without interaction.
  await video.evaluate(element => { const player = element as HTMLVideoElement; player.currentTime = player.duration - .2; });
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeLessThan(3);
  await page.getByRole('button', { name: 'Open Studio', exact: true }).click();
  await expect(page).toHaveURL(/#vocals$/);
  await expect(page.getByRole('heading', { name: 'Karaoke BGM.' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button');
  await expect(tabs).toHaveCount(5);
  await expect(tabs.first()).toHaveAccessibleName('Karaoke BGM');
  await expect(tabs.first()).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'YouTube link' })).toBeVisible();
  await expect(page.getByLabel('Choose audio file')).not.toHaveAttribute('multiple');
  await expect(page.getByText(/processing queue|export batch|choose batch output folder/i)).toHaveCount(0);
  for (const width of [390, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1080 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await expect(page.locator('body')).toHaveCSS('font-family', /Satoshi/);
  await expect(page.locator('.file-hint')).toHaveCSS('font-family', /Satoshi/);
  await page.getByRole('button', { name: 'Model settings' }).click();
  await expect(page.getByRole('dialog')).toContainText('Studio vocals');
  await expect(page.getByRole('dialog')).toContainText('HTDemucs');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page).toHaveURL(/\/explain$/);
  await expect(page.getByRole('heading', { name: 'How Stemify works.' })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('reveals the laptop on a phone and pauses autoplay if reduced motion is enabled', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const video = page.getByRole('region', { name: 'Karaoke walkthrough' }).locator('video');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.locator('.laptop').evaluate(element => (element as HTMLElement).style.getPropertyValue('--reveal'))).toBe('1');
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).paused)).toBe(true);
  await expect(page.locator('.bezel')).toHaveCSS('transform', 'none');
  await expect(page.locator('.hero-content')).toHaveCSS('transform', 'none');
  await expect(page.locator('.hero-walkthrough')).toHaveCSS('transform', 'none');
});

test('light mode has its own landing layout and preserves files through theme changes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  const heading = page.getByRole('heading', { name: 'Split a song. Keep what you want.' });
  await expect(heading).toBeVisible();
  await expect(heading.locator('em')).toHaveCSS('font-family', /Instrument Serif/);
  const walkthrough = page.getByRole('region', { name: 'Karaoke walkthrough' });
  await expect(walkthrough.getByRole('button')).toHaveCount(0);
  await expect(walkthrough.locator('video')).toHaveAttribute('poster', /karaoke-walkthrough.*\.jpg/);
  await expect(page.getByLabel('YouTube video link')).toHaveCount(0);
  await page.getByRole('button', { name: 'YouTube link', exact: true }).click();
  await expect(page.getByLabel('YouTube video link')).toBeVisible();
  await page.getByRole('button', { name: 'YouTube link', exact: true }).click();
  expect(await walkthrough.locator('.bezel').evaluate(element => getComputedStyle(element).transform)).toBe('none');
  const video = walkthrough.locator('video');
  await video.scrollIntoViewIfNeeded();
  expect(await video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBe(0);
  expect(await video.evaluate(element => (element as HTMLVideoElement).paused)).toBe(true);
  for (const width of [320, 390, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(heading).toBeVisible();
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page).toHaveURL(/#vocals$/);
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await expect(page.getByRole('button', { name: 'Remove vocals', exact: true })).toBeVisible();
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

test('Karaoke BGM starts with instrumental, supports solo/mute and both individual downloads', async ({ page }) => {
  await page.addInitScript(() => {
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    const ready = new Promise<void>(resolve => window.addEventListener('resume-test-decode', () => resolve(), { once: true }));
    OfflineAudioContext.prototype.decodeAudioData = async function (buffer) {
      await ready;
      return decode.call(this, buffer);
    };
  });
  await separationFixture(page); await page.goto('/#vocals');
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page.locator('.uploaded-audio .upload-chip-waveform')).toBeVisible();
  await page.getByRole('button', { name: 'Remove vocals', exact: true }).click();
  await expect(page.locator('.uploaded-audio')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.uploaded-audio .media-loader-lines')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Processing progress' })).not.toHaveAttribute('value');
  await page.evaluate(() => window.dispatchEvent(new Event('resume-test-decode')));
  await expect(page.getByRole('button', { name: 'Mute Vocals' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('progressbar', { name: 'Processing progress' })).toHaveCount(0);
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
  test.skip(process.env.STEMIFY_TEST_PREVIEW === '1', 'Imports development-only TypeScript modules.');
  test.skip(process.env.STEMIFY_TEST_PREVIEW === '1', 'Imports source functions from the development server; production DSP exports are checked through the UI.');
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
  test.skip(process.env.STEMIFY_TEST_PREVIEW === '1', 'Imports the source policy function; production device policy has separate UI checks.');
  const modelRequests: string[] = []; page.on('request', request => { if (request.url().includes('huggingface.co/') || request.url().includes('/__models/')) modelRequests.push(request.url()); });
  await page.goto('/#stems');
  const plan = await page.evaluate(async () => {
    Object.defineProperty(navigator, 'gpu', { configurable: true, value: { requestAdapter: async () => null } });
    const path = '/src/core/device.ts';
    const { planDevice } = await import(path);
    return planDevice({ mobile: true, memoryGiB: 4, cores: 8, gpu: false });
  }); expect(plan).toMatchObject({ backend: 'wasm', lowMemory: true, maxDuration: 600 }); expect(modelRequests).toEqual([]);
});

test('shows the walkthrough on each tool page and returns to the hero', async ({ page }) => {
  for (const [tool, name] of Object.entries({ stems: 'Stem splitter', vocals: 'Karaoke', tempo: 'BPM & key', 'yt-mp3': 'YouTube MP3', 'yt-mp4': 'YouTube MP4' })) {
    await page.goto('/#' + tool);
    await expect(page.getByRole('region', { name: name + ' walkthrough' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('link', { name: 'stemify' }).click();
  await expect(page.getByRole('heading', { name: 'Split a song. Keep what you want.' })).toBeVisible();
});

test('upload card selects and removes real files, while inertial scrolling respects reduced motion', async ({ page }) => {
  await page.goto('/#stems');
  await page.getByLabel('Choose audio file').setInputFiles(song());
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await page.getByRole('button', { name: 'Remove selected audio' }).click();
  await expect(page.getByRole('button', { name: 'Upload file', exact: true })).toBeVisible();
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
  await expect(page.getByRole('button', { name: 'MP3', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'MP4', exact: true })).toBeVisible();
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

test('uses top navigation without a desktop sidebar and keeps the mobile menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#vocals');
  const sidebar = page.getByRole('complementary', { name: 'Studio sidebar' });
  await expect(sidebar).toHaveCount(0);
  const navigation = page.getByRole('navigation', { name: 'Audio tools' });
  await expect(navigation.getByRole('button', { name: 'Karaoke BGM' })).toHaveAttribute('aria-current', 'page');
  await navigation.getByRole('button', { name: 'Stem Splitter' }).click();
  await expect(page).toHaveURL(/#stems$/);
  await expect(page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button', { name: 'Stem Splitter' })).toHaveAttribute('aria-current', 'page');

  await page.setViewportSize({ width: 320, height: 740 });
  await expect(sidebar).toHaveCount(0);
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.click();
  const drawer = page.getByRole('dialog', { name: 'Workspace' });
  await expect(drawer.getByRole('link', { name: 'Stem Splitter' })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await drawer.getByRole('link', { name: 'YT → MP4' }).click();
  await expect(page).toHaveURL(/#yt-mp4$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('region', { name: 'YouTube MP4 downloader' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('shows equal square source upload buttons on the landing page and in every audio tool', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const section of ['home', 'vocals', 'stems', 'tempo']) {
    await page.goto(`/#${section}`);
    const upload = page.getByRole('button', { name: 'Upload file', exact: true });
    const youtube = page.getByRole('button', { name: 'YouTube link', exact: true });
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(upload).toBeVisible();
      await expect(youtube).toBeVisible();
      const a = (await upload.boundingBox())!;
      const b = (await youtube.boundingBox())!;
      expect(Math.abs(a.width - a.height)).toBeLessThan(1);
      expect(Math.abs(b.width - b.height)).toBeLessThan(1);
      expect(Math.abs(a.width - b.width)).toBeLessThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await youtube.click();
    await expect(page.getByLabel('YouTube video link')).toBeVisible();
    await youtube.click();
    await expect(page.getByLabel('YouTube video link')).toHaveCount(0);
  }
});

test('uses a shared green fade and responsive layouts across the studio', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const workspace = page.locator('.workspace');
  const gradient = await workspace.evaluate(element => getComputedStyle(element).backgroundImage);
  expect(gradient).toContain('linear-gradient');
  expect(gradient).toContain('rgb(53, 89, 64)');
  for (const section of ['vocals', 'stems', 'tempo', 'yt-mp3', 'yt-mp4']) {
    await page.goto(`/#${section}`);
    await expect(workspace).toHaveCSS('background-image', gradient);
    const primary = page.locator('.studio-track, .youtube-downloader');
    const walkthrough = page.locator('.studio-walkthrough');
    await expect(walkthrough).toBeVisible();
    const desktopPrimary = (await primary.boundingBox())!;
    const desktopWalkthrough = (await walkthrough.boundingBox())!;
    expect(Math.abs(desktopWalkthrough.x + desktopWalkthrough.width / 2 - 720)).toBeLessThan(25);
    expect(desktopWalkthrough.y).toBeGreaterThan(desktopPrimary.y + desktopPrimary.height - 1);
    await page.setViewportSize({ width: 390, height: 844 });
    const mobilePrimary = (await primary.boundingBox())!;
    const mobileWalkthrough = (await walkthrough.boundingBox())!;
    expect(mobileWalkthrough.y).toBeGreaterThan(mobilePrimary.y + mobilePrimary.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(workspace).toHaveCSS('background-image', /rgb\(220, 233, 217\)/);
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page.locator('.explain-page')).toHaveCSS('background-image', /rgb\(220, 233, 217\)/);
});

test('loads a link or picks a local audio file from the landing page', async ({ page }) => {
  await videoLookupFixture(page);
  await page.route('**/api/youtube/import', route => route.fulfill({ status: 503, json: { error: 'YouTube import is temporarily unavailable.' } }));
  await page.goto('/#home');
  await expect(page.getByRole('navigation', { name: 'Landing navigation' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Audio tools' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Stem mixer demo' })).toHaveCount(0);
  const link = page.getByRole('button', { name: 'YouTube link', exact: true });
  await expect(link).toHaveAttribute('aria-expanded', 'false');
  await link.click();
  await page.getByLabel('YouTube video link').fill('https://youtu.be/BaW_jenozKc');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(page.getByRole('link', { name: 'Connect helper' })).toHaveCount(0);
  const picker = page.getByRole('button', { name: 'Upload file', exact: true });
  await picker.focus();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), picker.press('Enter')]);
  await chooser.setFiles(song());
  await expect(page).toHaveURL(/#vocals$/);
  await expect(page.locator('.uploaded-audio')).toContainText('Studio song.wav');
  await expect(page.getByRole('region', { name: 'Karaoke walkthrough' })).toHaveCount(0);
});

test('drops a local audio file from the landing page', async ({ page }) => {
  await page.goto('/');
  const fixture = song(.25);
  const transfer = await page.evaluateHandle(({ name, bytes, type }) => {
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(bytes)], name, { type }));
    return files;
  }, { name: fixture.name, bytes: Array.from(fixture.buffer), type: fixture.mimeType });
  const target = page.getByRole('button', { name: 'Upload file', exact: true });
  await target.dispatchEvent('dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop it', { exact: true })).toBeVisible();
  await target.dispatchEvent('drop', { dataTransfer: transfer });
  await expect(page).toHaveURL(/#vocals$/);
  await expect(page.locator('.uploaded-audio')).toContainText(fixture.name);
});

test('centers the original laptop walkthrough on every tool and opens its hinge when scrolled into view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  const media = { vocals: ['Karaoke walkthrough','karaoke'], stems: ['Stem splitter walkthrough','stem'], tempo: ['BPM & key walkthrough','tempo'], 'yt-mp3': ['YouTube MP3 walkthrough','yt-mp3'], 'yt-mp4': ['YouTube MP4 walkthrough','yt-mp4'] };
  const sources = new Set<string>();
  for (const [route, [heading, prefix]] of Object.entries(media)) {
    await page.goto(`/#${route}`);
    const frame = page.locator('.studio-walkthrough .studio-laptop');
    await expect(page.getByRole('region', { name: heading, exact: true })).toBeVisible();
    await expect(frame.locator('.screen video')).toBeVisible();
    await expect(page.getByRole('region', { name: heading, exact: true }).getByRole('button')).toHaveCount(0);
    expect(await frame.locator('video').evaluate(el => { const player = el as HTMLVideoElement; return player.loop && player.muted && !player.controls; })).toBe(true);
    await expect(frame.locator('video source[type="video/webm"]')).toHaveAttribute('src', new RegExp(`${prefix}-walkthrough.*\\.webm`));
    await expect(frame.locator('video source[type="video/mp4"]')).toHaveAttribute('src', new RegExp(`${prefix}-walkthrough.*\\.mp4`));
    await expect(frame.locator('video')).toHaveAttribute('poster', new RegExp(`${prefix}-walkthrough.*\\.jpg`));
    sources.add((await frame.locator('video source[type="video/webm"]').getAttribute('src'))!);
    await expect(frame.locator('.screen-notch')).toBeVisible();
    await expect(frame.locator('.laptop-base')).toBeVisible();
    await frame.scrollIntoViewIfNeeded();
    await expect(frame).toHaveAttribute('data-open', 'true');
    await expect.poll(() => frame.locator('.bezel').evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).isIdentity)).toBe(true);
    await expect.poll(() => frame.locator('video').evaluate(el => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(1);
    await expect.poll(() => frame.locator('video').evaluate(el => (el as HTMLVideoElement).currentSrc)).toMatch(/\.webm(?:\?|$)/);
    expect(await frame.locator('video').evaluate(el => ({ muted: (el as HTMLVideoElement).muted, failed: Boolean((el as HTMLVideoElement).error) }))).toEqual({ muted: true, failed: false });
    const bounds = (await frame.boundingBox())!;
    expect(Math.abs(bounds.x + bounds.width / 2 - 720)).toBeLessThan(25);
    expect(bounds.width).toBeGreaterThan(800);
  }
  expect(sources.size).toBe(5);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#vocals');
  const frame = page.locator('.studio-walkthrough .studio-laptop');
  await frame.scrollIntoViewIfNeeded();
  await expect(frame.locator('.bezel')).toHaveCSS('transform', 'none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
