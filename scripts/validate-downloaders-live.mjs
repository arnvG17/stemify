import { chromium } from '@playwright/test';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
const base = process.env.AUDIO_LAB_BASE_URL || 'https://stemify.kriv.workers.dev';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [], report = { base, sections: [], retrievals: [], errors };
  page.on('pageerror', error => errors.push(error.message));
  for (const format of ['mp3', 'mp4']) {
    await page.goto(`${base}/#yt-${format}`);
    await page.getByRole('heading', { name: `YT → ${format.toUpperCase()}.` }).waitFor();
    const tabs = await page.getByRole('navigation', { name: 'Audio tools' }).getByRole('button').count();
    const fitsPhone = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    report.sections.push({ format, tabs, fitsPhone });
    if (tabs !== 5 || !fitsPhone) throw new Error('The live downloader navigation failed.');
    await page.getByLabel('YouTube video link').fill('https://youtu.be/jNQXAC9IVRw');
    const response = page.waitForResponse(response => response.url().endsWith(format === 'mp3' ? '/api/youtube/import' : '/api/youtube/video'), { timeout: 240_000 });
    const result = Promise.race([
      page.waitForEvent('download', { timeout: 240_000 }).then(async download => {
        const path = await download.path();
        if (!path) return { downloaded: false, error: await download.failure() };
        return { downloaded: true, filename: download.suggestedFilename(), bytes: (await readFile(path)).length };
      }),
      page.getByRole('alert').waitFor({ timeout: 240_000 }).then(async () => ({ downloaded: false, error: await page.getByRole('alert').innerText() })),
    ]);
    await page.getByRole('button', { name: `Download ${format.toUpperCase()}`, exact: true }).click();
    const outcome = await result;
    report.retrievals.push({ format, status: (await response).status(), ...outcome });
  }
  await mkdir('experiments/results', { recursive: true });
  await writeFile('experiments/results/downloaders-live.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length || report.retrievals.some(result => !result.downloaded)) process.exitCode = 1;
} finally { await browser.close(); }
