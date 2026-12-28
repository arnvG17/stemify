// Use only local authorized inputs. Pass MP3 paths for 180, 300 and 600 s.
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const path of process.argv.slice(2)) {
    const context = await browser.newContext({ ...devices['Pixel 7'] });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'deviceMemory', { value: 4 });
      Object.defineProperty(navigator, 'gpu', { get() { throw Error('Unexpected GPU access'); } });
    });
    const page = await context.newPage();
    let requests = 0;
    context.on('request', r => { if (new URL(r.url()).pathname.endsWith('.onnx')) requests++; });
    for (const run of ['cold', 'cached']) {
      if (run === 'cached') await page.reload();
      else await page.goto(new URL('#vocals', process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:4273/').href);
      await page.getByLabel('Choose audio file').setInputFiles(path);
      const start = Date.now();
      await page.getByRole('button', { name: 'Remove vocals' }).click();
      const estimates = [];
      const timer = setInterval(async () => {
        const text = await page.locator('.separation-status-bottom').textContent({ timeout: 500 }).catch(() => '');
        const match = /About (\d+):(\d+) left/.exec(text);
        if (match) estimates.push((Date.now() - start) / 1000 + Number(match[1]) * 60 + Number(match[2]));
      }, 2000);
      try { await page.locator('.round-play:enabled, .notice').first().waitFor({ timeout: 1200000 }); }
      finally { clearInterval(timer); }
      const seconds = (Date.now() - start) / 1000;
      if (await page.locator('.notice').count()) throw Error(await page.locator('.notice').innerText());
      const duration = Number(await page.locator('.mixer-card').getAttribute('data-sample-count')) / 22050;
      const errors = estimates.map(t => Math.abs(t - seconds)).sort((a,b) => a-b);
      console.log(JSON.stringify({ duration, run, seconds, requests, medianEtaError: errors[Math.floor(errors.length / 2)] }));
      assert.equal(requests, 1);
    }
    await context.close();
  }
} finally { await browser.close(); }
