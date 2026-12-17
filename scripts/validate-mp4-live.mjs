import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { parseBuffer } from 'music-metadata';

const base = process.env.AUDIO_LAB_BASE_URL || 'https://stemify.kriv.workers.dev';
const source = process.env.STEMIFY_YOUTUBE_URL || 'https://youtu.be/jNQXAC9IVRw';
const expected = Number(process.env.STEMIFY_EXPECT_SECONDS || 19);
const id = new URL(source).searchParams.get('v') || new URL(source).pathname.slice(1);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const started = Date.now();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${base}/#yt-mp4`);
  await page.getByRole('heading', { name: 'YT → MP4.' }).waitFor();
  await page.getByLabel('YouTube video link').fill(source);
  const receiving = page.waitForEvent('download', { timeout: 240_000 });
  const outcome = Promise.race([
    receiving.then(download => ({ download })),
    page.getByRole('alert').waitFor({ timeout: 240_000 }).then(async () => ({ error: await page.getByRole('alert').innerText() })),
  ]);
  await page.getByRole('button', { name: 'Download MP4', exact: true }).click();
  const result = await outcome;
  if (result.error) throw new Error(result.error);
  const bytes = await readFile(await result.download.path());
  const metadata = await parseBuffer(bytes, 'video/mp4');
  if (!metadata.format.numberOfChannels || !metadata.format.trackInfo?.some(track => track.codecName === '<avc1>')) throw new Error('The file is missing its audio or video track.');
  if (Math.abs(metadata.format.duration - expected) > 1) throw new Error(`Expected the whole ${expected}-second video, got ${metadata.format.duration}.`);
  const fitsPhone = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  if (!fitsPhone || errors.length) throw new Error('The live phone interface failed.');
  await mkdir('experiments/results', { recursive: true });
  const stem = `experiments/results/mp4-${new URL(base).hostname}-${id}`, path = resolve(`${stem}.mp4`);
  await writeFile(path, bytes);
  let probe;
  const ffprobe = resolve('helper/.tools/bin/ffprobe.exe'), ffmpeg = resolve('helper/.tools/bin/ffmpeg.exe');
  if (await access(ffprobe).then(() => true, () => false)) {
    const check = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name,codec_type,duration,start_time', '-show_entries', 'format=duration,size', '-of', 'json', path], { encoding: 'utf8', windowsHide: true });
    if (check.status !== 0) throw new Error(check.stderr);
    probe = JSON.parse(check.stdout);
    if (!probe.streams.some(stream => stream.codec_type === 'video') || !probe.streams.some(stream => stream.codec_type === 'audio')) throw new Error('Native inspection did not find both tracks.');
    const decode = spawnSync(ffmpeg, ['-v', 'error', '-i', path, '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    if (decode.status !== 0 || decode.stderr.trim()) throw new Error(decode.stderr || 'Native playback decoding failed.');
  }
  const report = { base, source, filename: result.download.suggestedFilename(), bytes: bytes.length, duration: metadata.format.duration, fitsPhone, probe, errors, elapsedSeconds: (Date.now() - started) / 1000 };
  await writeFile(`${stem}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
