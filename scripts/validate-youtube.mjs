// Optional live smoke; YouTube can deny requests. No cookies or bypasses.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:5173/'}#tempo`);
  await page.getByRole('button', { name: 'Paste YouTube link' }).click();
  await page.getByLabel('YouTube video link').fill(process.argv[2] || 'https://www.youtube.com/watch?v=YE7VzlLtp-4');
  await page.getByRole('button', { name: 'Import audio', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.tempo-track, .youtube-error'), null, { timeout: 240000 });
  const failure = await page.locator('.youtube-error').allTextContents().then(messages => messages.join('') || null);
  const report = { imported: !failure && !!(await page.locator('.tempo-track').count()), error: failure, source: await page.locator('.tempo-track strong').allTextContents(), pageErrors: errors };
  if (report.imported) {
    await page.getByLabel('Original BPM').fill('100');
    await page.getByRole('button', { name: 'Play audio', exact: true }).waitFor({ timeout: 30000 });
    report.decoded = true;
  }
  await page.screenshot({ path: 'experiments/results/youtube-import.png', fullPage: true });
  await writeFile('experiments/results/youtube-live.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.imported || errors.length) process.exitCode = 1;
} finally { await browser.close(); }
