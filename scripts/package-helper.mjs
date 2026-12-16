import { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from '@zip.js/zip.js';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const files = ['server.mjs', 'jobs.mjs', 'youtube-url.mjs', 'setup.mjs', 'setup-windows.ps1', 'Setup.cmd', 'Start.cmd', 'README.md'];
const destination = new Uint8ArrayWriter(), writer = new ZipWriter(destination, { level: 6, useWebWorkers: false });
for (const file of files) await writer.add(`Stemify Helper/${file}`, new Uint8ArrayReader(await readFile(`helper/${file}`)));
await writer.add('Stemify Helper/LICENSE', new Uint8ArrayReader(await readFile('LICENSE')));
await mkdir('public', { recursive: true });
await writeFile('public/audio-lab-helper.zip', await writer.close());
console.log('Packaged public/audio-lab-helper.zip (source installer; binaries download during Setup).');
