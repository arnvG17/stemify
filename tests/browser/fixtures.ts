import { type Page } from '@playwright/test';
import { wavHeader, interleave } from '../../src/export/wav';
export function song(seconds = 2, sampleRate = 44100) {
  const length = Math.round(sampleRate * seconds);
  const channels = [Float32Array.from({ length }, (_, i) => 0.4 * Math.sin(2 * Math.PI * 440 * i / sampleRate)), Float32Array.from({ length }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 330 * i / sampleRate))];
  const buffer = Buffer.concat([Buffer.from(wavHeader(length, 2, sampleRate)), Buffer.from(interleave(channels, 0, length))]);
  return { name: 'Studio song.wav', mimeType: 'audio/wav', buffer };
}
/** Fast UI tests still decode, play, mix, and encode real PCM; model inference is deterministic here. */
export async function separationFixture(page: Page) {
  await page.route(/\/(?:src\/workers\/(?:processing|vocals)\.worker\.ts|assets\/(?:processing|vocals)\.worker-[^/]+\.js)(?:\?.*)?$/, route => route.fulfill({ contentType: 'text/javascript', headers: { 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin' }, body: `
    self.onmessage = ({ data }) => {
      const names = data.tool === 'stems' ? ['Drums', 'Bass', 'Other', 'Vocals'] : ['Vocals', 'Instrumental'];
      const weights = data.tool === 'stems' ? [0.4, 0.2, 0.15, 0.25] : [0.25, 0.75];
      const tracks = names.map((name, i) => ({ name, channels: data.channels.map(c => Float32Array.from(c, v => v * weights[i])), peaks: new Float32Array(200).fill(0.4 * weights[i]) }));
      self.postMessage({ type: 'result', id: data.id, tracks, sampleRate: data.sampleRate, metrics: { elapsedMs: 1, inferenceMs: 1, loadMs: 0, engine: 'fixture', segments: 1 } });
    };
  ` }));
}
