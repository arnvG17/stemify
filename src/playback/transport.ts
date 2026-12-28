import type { MixState, Track } from '../core/types';
/** Every stem shares one sample clock. HTML audio elements are not clocks. */
export class Transport {
  private context?: AudioContext;
  private buffers: AudioBuffer[] = [];
  private sources: AudioBufferSourceNode[] = [];
  private gains: GainNode[] = [];
  private master?: GainNode;
  private startedAt = 0;
  private offset = 0;
  private generation = 0;
  private playRequest = 0;
  playing = false;
  duration = 0;
  volumes: number[] = [];
  muted = new Set<number>();
  soloed = new Set<number>();
  async load(tracks: Track[], sampleRate: number, mix?: MixState) {
    this.clear();
    const generation = this.generation;
    this.context ??= new AudioContext();
    const context = this.context;
    this.master = context.createGain(); this.master.gain.value = 0.7; this.master.connect(context.destination);
    for (const track of tracks) {
      const buffer = context.createBuffer(track.channels.length, track.channels[0].length, sampleRate);
      for (let c = 0; c < track.channels.length; c++) {
        for (let start = 0; start < buffer.length; start += 262144) {
          buffer.copyToChannel(track.channels[c].subarray(start, start + 262144) as Float32Array<ArrayBuffer>, c, start);
          if (start % 1048576 === 0) await new Promise(resolve => setTimeout(resolve, 0));
          if (generation !== this.generation) return;
        }
      }
      this.buffers.push(buffer);
      const gain = context.createGain(); gain.connect(this.master); this.gains.push(gain);
    }
    this.volumes = tracks.map(() => 1); this.duration = this.buffers[0]?.duration ?? 0;
    if (mix) this.setMix(mix);
    this.applyGains();
  }
  setMix(mix: MixState) { this.volumes = [...mix.volumes]; this.muted = new Set(mix.muted); this.soloed = new Set(mix.solo === null ? [] : [mix.solo]); this.applyGains(); }
  setListeningVolume(volume: number) { if (this.master) this.master.gain.value = Math.max(0, Math.min(1, volume)); }
  position() { return this.playing && this.context ? Math.max(0, Math.min(this.duration, this.offset + this.context.currentTime - this.startedAt)) : this.offset; }
  async play() {
    if (!this.context || !this.buffers.length || this.playing) return;
    const context = this.context, generation = this.generation, request = ++this.playRequest;
    try { await context.resume(); }
    catch (error) { if (generation !== this.generation || context !== this.context) return; throw error; }
    if (generation !== this.generation || context !== this.context || request !== this.playRequest || this.playing) return;
    if (this.offset >= this.duration) this.offset = 0;
    this.startedAt = this.context.currentTime + 0.05;
    this.sources = this.buffers.map((buffer, index) => {
      const source = this.context!.createBufferSource(); source.buffer = buffer; source.connect(this.gains[index]); source.start(this.startedAt, this.offset); return source;
    });
    this.playing = true;
  }
  async ensurePlaying() {
    const context = this.context;
    if (!context || !this.playing || context.state !== 'suspended') return;
    await context.resume();
    if (context === this.context && context.state === 'suspended') this.pause();
  }
  pause() {
    this.playRequest++;
    this.offset = this.position(); this.playing = false;
    for (const source of this.sources) { try { source.stop(); } catch { /* Already ended. */ } source.disconnect(); }
    this.sources = [];
  }
  seek(seconds: number) { const wasPlaying = this.playing; this.pause(); this.offset = Math.max(0, Math.min(this.duration, seconds)); if (wasPlaying) void this.play(); }
  applyGains() { this.gains.forEach((gain, index) => { gain.gain.value = this.muted.has(index) || (this.soloed.size > 0 && !this.soloed.has(index)) ? 0 : this.volumes[index]; }); }
  clear() { this.generation++; this.pause(); this.buffers = []; this.gains.forEach(gain => gain.disconnect()); this.gains = []; this.master?.disconnect(); this.master = undefined; this.duration = 0; this.offset = 0; this.muted.clear(); this.soloed.clear(); }
  async dispose() { this.clear(); const context = this.context; this.context = undefined; if (context?.state !== 'closed') await context?.close(); }
}
