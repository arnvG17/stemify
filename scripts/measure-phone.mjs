import { chromium, devices } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
const base = process.env.AUDIO_LAB_BASE_URL || 'http://127.0.0.1:5190';
const label = process.argv[2] || 'current';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = [];
try {
  for (const route of ['home', 'yt-mp3', 'tempo']) {
    const { defaultBrowserType: _, ...phone } = devices['Pixel 7'];
    const context = await browser.newContext(phone);
    await context.addInitScript(() => {
      window.phoneMetrics = { raf: 0, longTasks: [], lcp: 0 };
      const request = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = fn => request(time => { window.phoneMetrics.raf++; fn(time); });
      new PerformanceObserver(list => list.getEntries().forEach(entry => window.phoneMetrics.longTasks.push(entry.duration))).observe({ type: 'longtask', buffered: true });
      new PerformanceObserver(list => { window.phoneMetrics.lcp = list.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.goto(`${base}/#${route}`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForTimeout(1200);
    const before = await page.evaluate(() => window.phoneMetrics.raf);
    await page.waitForTimeout(1000);
    const entry = await page.evaluate(({ route, before }) => ({
      route, idleRafCallbacksPerSecond: window.phoneMetrics.raf - before,
      lcp: Math.round(window.phoneMetrics.lcp), longTaskMs: Math.round(window.phoneMetrics.longTasks.reduce((a,b)=>a+b,0)),
      lenis: document.documentElement.classList.contains('lenis'), overflow: document.documentElement.scrollWidth > innerWidth,
      resources: performance.getEntriesByType('resource').map(r=>({ name: new URL(r.name).pathname, bytes: r.decodedBodySize, type: r.initiatorType })),
    }), {route,before});
    entry.javascriptBytes = entry.resources.filter(r=>r.name.endsWith('.js')).reduce((a,r)=>a+r.bytes,0);
    report.push(entry);
    await context.close();
  }
} finally { await browser.close(); }
await mkdir('experiments/results', {recursive:true});
await writeFile(`experiments/results/phone-${label}.json`, JSON.stringify({base,label,cpuSlowdown:4,physicalPhone:false,routes:report},null,2));
console.log(JSON.stringify(report.map(({resources,...entry})=>entry)));
