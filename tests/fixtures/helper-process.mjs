// Deterministic child process for lifecycle tests; no external network/media.
import { writeFile } from 'node:fs/promises';
const mode = process.argv[2], url = process.argv.at(-1);
if (mode === 'probe') console.log(JSON.stringify({ format: { duration: 2 } }));
else if (process.argv.includes('--dump-single-json')) console.log(JSON.stringify({ title: 'Test audio', duration: url?.includes('toolong0000') ? 601 : 2, live_status: 'not_live' }));
else {
  console.log('AL_PROGRESS:25.0%');
  if (url?.includes('slow0000000')) await new Promise(resolve => setTimeout(resolve, 60_000));
  console.log('AL_CONVERT');
  await writeFile('audio.mp3', new Uint8Array([1, 2, 3, 4]));
}
