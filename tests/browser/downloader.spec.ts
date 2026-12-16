import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('both downloader tabs have their own routes and fit phone and desktop layouts in both themes', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#home');
  await page.getByRole('region', { name: 'YouTube download tools' }).getByRole('button', { name: /YT → MP3/ }).click();
  await expect(page).toHaveURL(/#yt-mp3$/);
  await expect(page.getByRole('heading', { name: 'YT → MP3.' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button')).toHaveCount(5);
  await expect(page.getByRole('region', { name: 'Device processing check' })).toHaveCount(0);
  for (const format of ['MP3', 'MP4']) {
    await page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button', { name: `YT → ${format}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: `YT → ${format}.` })).toBeVisible();
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => localStorage.setItem('stemify-theme', theme), theme);
      await page.reload();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect(page.getByRole('button', { name: `Download ${format}`, exact: true })).toBeVisible();
      }
    }
  }
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'YT → MP3.' })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const format of ['mp3', 'mp4'] as const) {
  test(`saves the exact ${format.toUpperCase()} file and saves again without another provider call`, async ({ page }) => {
    const bytes = await readFile(`tests/fixtures/${format === 'mp3' ? 'tone.mp3' : 'video.mp4'}`);
    let calls = 0;
    await page.route(`**/api/youtube/${format === 'mp3' ? 'import' : 'video'}`, async route => {
      calls++;
      expect(route.request().postDataJSON()).toEqual({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' });
      await route.fulfill({ body: bytes, headers: { 'Content-Type': format === 'mp3' ? 'audio/mpeg' : 'video/mp4', 'X-Audio-Title': 'Test%20download', 'X-Audio-Duration': '1', 'X-Audio-Bytes': String(bytes.length) } });
    });
    await page.goto(`/#yt-${format}`);
    await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw?t=4');
    const saving = page.waitForEvent('download');
    await page.getByRole('button', { name: `Download ${format.toUpperCase()}`, exact: true }).click();
    const download = await saving;
    expect(download.suggestedFilename()).toBe(`Test download.${format}`);
    expect(await readFile((await download.path())!)).toEqual(bytes);
    await expect(page.getByRole('status')).toContainText('download has started');
    const savingAgain = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save again', exact: true }).click();
    expect(await readFile((await (await savingAgain).path())!)).toEqual(bytes);
    expect(calls).toBe(1);
    await expect(page.locator('.mixer-card, .operation-card, .device-check')).toHaveCount(0);
  });
}

test('invalid links make no request, upstream errors allow retry, and navigation cancels late video downloads', async ({ page }) => {
  let calls = 0, finished = false;
  const bytes = await readFile('tests/fixtures/video.mp4');
  await page.route('**/api/youtube/video', async route => {
    calls++;
    if (calls === 1) await route.fulfill({ status: 503, json: { error: 'The video provider is temporarily unavailable.' } });
    else {
      await new Promise(resolve => setTimeout(resolve, 1000));
      await route.fulfill({ body: bytes, headers: { 'Content-Type': 'video/mp4', 'X-Audio-Title': 'Late%20video' } }).catch(() => {});
      finished = true;
    }
  });
  await page.goto('/#yt-mp4');
  await page.getByLabel('YouTube video link').fill('https://untrusted.example/video');
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('one YouTube video'); expect(calls).toBe(0);
  await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('temporarily unavailable');
  await expect(page.getByRole('button', { name: 'Download MP4', exact: true })).toBeEnabled();
  let downloads = 0; page.on('download', () => downloads++);
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  await expect.poll(() => calls).toBe(2);
  await page.getByRole('button', { name: 'YT → MP3', exact: true }).click();
  await expect.poll(() => finished).toBe(true);
  await expect(page.getByRole('heading', { name: 'YT → MP3.' })).toBeVisible();
  expect(downloads).toBe(0);
});
