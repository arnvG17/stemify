import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Transport } from '../src/playback/transport';

class AudioContextStub {
  static current: AudioContextStub;
  currentTime = 0;
  state = 'suspended';
  destination = {};
  sources: { start: ReturnType<typeof vi.fn> }[] = [];
  gains: { gain: { value: number }; connect(): void; disconnect(): void }[] = [];
  resumeDone!: () => void;
  resumed = new Promise<void>(resolve => { this.resumeDone = resolve; });
  constructor() { AudioContextStub.current = this; }
  createGain() { const gain = { gain: { value: 1 }, connect() {}, disconnect() {} }; this.gains.push(gain); return gain; }
  createBuffer(_channels: number, length: number, rate: number) { return { length, duration: length / rate, copyToChannel() {} }; }
  createBufferSource() {
    const source = { start: vi.fn(), stop() {}, connect() {}, disconnect() {} };
    this.sources.push(source); return source;
  }
  resume() { return this.resumed; }
  async close() { this.state = 'closed'; }
}
beforeEach(() => vi.stubGlobal('AudioContext', AudioContextStub));
afterEach(() => vi.unstubAllGlobals());
const tracks = ['Vocals', 'Instrumental'].map(name => ({ name, channels: [new Float32Array(16), new Float32Array(16)], peaks: new Float32Array(2) }));

it('does not restart cleared audio when an outstanding resume resolves', async () => {
  const transport = new Transport();
  await transport.load(tracks, 44100);
  const context = AudioContextStub.current, starting = transport.play();
  transport.clear(); context.resumeDone(); await starting;
  expect(context.sources).toHaveLength(0);
  expect(transport.playing).toBe(false);
  await transport.dispose();
});

it('coalesces repeated play requests and schedules every stem at the same time', async () => {
  const transport = new Transport();
  await transport.load(tracks, 44100);
  const context = AudioContextStub.current;
  const first = transport.play(), second = transport.play();
  context.resumeDone(); await Promise.all([first, second]);
  expect(context.sources).toHaveLength(2);
  expect(context.sources[0].start.mock.calls).toEqual(context.sources[1].start.mock.calls);
  expect(transport.position()).toBe(0);
  await transport.dispose();
});

it.each([
  { names: ['Vocals', 'Instrumental'] },
  { names: ['Drums', 'Bass', 'Other', 'Vocals'] },
])('starts separated previews with the complete mix: $names', async ({ names }) => {
  const transport = new Transport();
  await transport.load(names.map(name => ({ name, channels: [new Float32Array(16), new Float32Array(16)], peaks: new Float32Array(2) })), 44100);
  expect([...transport.soloed]).toEqual([]);
  expect(AudioContextStub.current.gains.slice(1).map(gain => gain.gain.value)).toEqual(names.map(() => 1));
  await transport.dispose();
});

it('keeps single-track tempo and original previews at their normal level', async () => {
  const transport = new Transport();
  await transport.load([{ ...tracks[0], name: 'Processed' }], 44100);
  expect(transport.soloed.size).toBe(0);
  expect(AudioContextStub.current.gains[1].gain.value).toBe(1);
  await transport.dispose();
});

it('applies shared mixer settings separately from listening volume', async () => {
  const transport = new Transport();
  await transport.load(tracks, 44100, { volumes: [0.5, 1.25], muted: [0], solo: null });
  expect(AudioContextStub.current.gains.slice(1).map(g => g.gain.value)).toEqual([0, 1.25]);
  transport.setListeningVolume(0.4);
  expect(AudioContextStub.current.gains[0].gain.value).toBe(0.4);
  transport.setMix({ volumes: [0.5, 1.25], muted: [], solo: 0 });
  expect(AudioContextStub.current.gains.slice(1).map(g => g.gain.value)).toEqual([0.5, 0]);
  await transport.dispose();
});

it('does not begin playback if pause happens while the context is resuming', async () => {
  const transport = new Transport(); await transport.load(tracks, 44100);
  const context = AudioContextStub.current, playing = transport.play();
  transport.pause(); context.resumeDone(); await playing;
  expect(context.sources).toHaveLength(0); expect(transport.playing).toBe(false);
  await transport.dispose();
});
