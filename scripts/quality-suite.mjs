// Verify the website against the exact GPU output selected by the user.
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const destination = join(root, 'experiments/results/dermot-quality');
await mkdir(destination, { recursive: true });
const environment = JSON.parse(await readFile(join(destination, 'environment.json'), 'utf8'));
const input = JSON.parse(await readFile(join(destination, 'input.json'), 'utf8'));
const python = environment.python;
const node = process.execPath;
const browser = tool => [node, ['scripts/quality-browser.mjs', '--backend', 'webgpu', '--tool', tool, '--scope', 'full', '--prefix', 'website', '--input', input.source, '--reference', 'browser-' + tool + '-webgpu']];
const phases = [
  ['website-stems-full', ...browser('stems')],
  ['website-vocals-full', ...browser('vocals')],
];
const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : phases[0][0];
const startIndex = phases.findIndex(phase => phase[0] === from);
if (startIndex < 0) throw new Error('Unknown starting phase: ' + from);
const statusPath = join(destination, 'suite-status.json');
const records = [];
try {
  const previous = JSON.parse(await readFile(statusPath, 'utf8'));
  records.push(...previous.phases.filter(phase => phase.stage === 'passed'));
} catch { /* First run. */ }

async function runPhase(name, executable, args) {
  const started = new Date().toISOString();
  console.log('START ' + name + ' ' + started);
  await writeFile(statusPath, JSON.stringify({ stage: 'running', active: name, started, phases: records }, null, 2));
  const log = createWriteStream(join(destination, name + '.log'), { flags: 'a' });
  let recent = '';
  const exitCode = await new Promise((resolvePromise, reject) => {
    const child = spawn(executable, args, {
      cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AUDIO_LAB_BASE_URL: process.env.AUDIO_LAB_BASE_URL ?? 'http://127.0.0.1:5183/', PYTHONUNBUFFERED: '1' },
    });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
      log.write(chunk); process.stdout.write(chunk);
      recent = (recent + chunk.toString()).slice(-4000);
    });
    child.once('error', reject);
    child.once('exit', code => resolvePromise(code));
  });
  await new Promise(resolvePromise => log.end(resolvePromise));
  const record = { name, started, finished: new Date().toISOString(), exitCode, stage: exitCode === 0 ? 'passed' : 'failed' };
  records.push(record);
  await appendFile(join(destination, 'suite-events.jsonl'), JSON.stringify(record) + '\n');
  if (exitCode !== 0) {
    await writeFile(statusPath, JSON.stringify({ stage: 'failed', active: name, phases: records, recent }, null, 2));
    throw new Error('Comparison phase failed: ' + name);
  }
  console.log('FINISHED ' + name);
}

for (const [name, executable, args] of phases.slice(startIndex)) await runPhase(name, executable, args);
await runPhase('report', python, ['experiments/native/quality_report.py']);
await writeFile(statusPath, JSON.stringify({ stage: 'completed', active: null, phases: records }, null, 2));
console.log('APPROVED WEBSITE RECIPE VERIFIED');
