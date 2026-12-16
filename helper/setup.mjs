import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
const directory = join(import.meta.dirname, '.tools'), bin = join(directory, 'bin');
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('The automatic installer currently supports Windows x64. See the helper README for other systems.');
if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Use Node.js 22 or later, or run Setup.cmd to install a portable copy.');
await mkdir(bin, { recursive: true });
async function response(url) {
  const result = await fetch(url, { headers: { 'User-Agent': 'AudioLab-LocalHelper-Setup' }, signal: AbortSignal.timeout(10 * 60_000) });
  if (!result.ok) throw new Error(`Download failed (${result.status}): ${url}`);
  return result;
}
async function download(url, target, expected) {
  console.log(`Downloading ${target.split(/[\\/]/).pop()}…`);
  const result = await response(url), hash = createHash('sha256');
  let total = 0, reported = 0;
  await pipeline(Readable.fromWeb(result.body), new Transform({ transform(chunk, _encoding, callback) {
    total += chunk.length;
    if (total > 250 * 1024 * 1024) return callback(new Error('Installer download exceeded its size limit.'));
    hash.update(chunk);
    if (total - reported > 20 * 1024 * 1024) { console.log(`${Math.round(total / 1024 / 1024)} MiB received`); reported = total; }
    callback(null, chunk);
  } }), createWriteStream(target + '.download'));
  if (hash.digest('hex') !== expected.toLowerCase()) { await unlink(target + '.download'); throw new Error('SHA-256 check failed. Nothing was installed; rerun Setup.'); }
  if (existsSync(target)) await unlink(target);
  await rename(target + '.download', target);
}
const release = await (await response('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest')).json();
const exe = release.assets.find(asset => asset.name === 'yt-dlp.exe'), sums = release.assets.find(asset => asset.name === 'SHA2-256SUMS');
if (!exe || !sums) throw new Error('The yt-dlp release does not contain the expected Windows files.');
const checksums = await (await response(sums.browser_download_url)).text();
const expected = checksums.split(/\r?\n/).map(line => line.trim().split(/\s+/)).find(parts => parts[1]?.replace(/^\*/, '') === 'yt-dlp.exe')?.[0];
if (!/^[a-f\d]{64}$/i.test(expected || '')) throw new Error('The yt-dlp checksum could not be verified.');
await download(exe.browser_download_url, join(bin, 'yt-dlp.exe'), expected);
const ffmpegUrl = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
const ffmpegHash = (await (await response(ffmpegUrl + '.sha256')).text()).match(/\b[a-f\d]{64}\b/i)?.[0];
if (!ffmpegHash) throw new Error('The FFmpeg checksum could not be verified.');
const zip = join(directory, 'ffmpeg.zip');
await download(ffmpegUrl, zip, ffmpegHash);
// Extract only these explicitly named files; never extract arbitrary ZIP paths.
const extraction = join(directory, 'extract-ffmpeg.ps1');
await writeFile(extraction, `param([string]$Archive,[string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($Archive)
try {
  foreach ($name in @('ffmpeg.exe','ffprobe.exe')) {
    $entry = @($zip.Entries | Where-Object { $_.FullName -match ('/bin/' + [regex]::Escape($name) + '$') })
    if ($entry.Count -ne 1) { throw ('Expected one ' + $name) }
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry[0], (Join-Path $Destination $name), $true)
  }
  $license = @($zip.Entries | Where-Object { $_.FullName -match '/LICENSE$' -or $_.FullName -match '/LICENSE.txt$' }) | Select-Object -First 1
  if ($license) { [System.IO.Compression.ZipFileExtensions]::ExtractToFile($license, (Join-Path $Destination 'FFMPEG-LICENSE.txt'), $true) }
} finally { $zip.Dispose() }
`);
await execute('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', extraction, '-Archive', zip, '-Destination', bin], { windowsHide: true });
await unlink(zip); await unlink(extraction);
await execute(join(bin, 'yt-dlp.exe'), ['--version'], { windowsHide: true });
await execute(join(bin, 'ffmpeg.exe'), ['-version'], { windowsHide: true });
await execute(join(bin, 'ffprobe.exe'), ['-version'], { windowsHide: true });
await writeFile(join(directory, 'versions.json'), JSON.stringify({ installedAt: new Date().toISOString(), ytdlp: release.tag_name, ytdlpSha256: expected, ffmpegSource: ffmpegUrl, ffmpegSha256: ffmpegHash, node: process.versions.node }, null, 2));
console.log('Helper setup complete. Double-click Start.cmd, or run npm run helper from the Stemify project.');
