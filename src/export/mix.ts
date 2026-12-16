import type { MixState, Tool, Track } from '../core/types';

export function initialMix(tracks: Track[], tool: Tool): MixState {
  return { volumes: tracks.map(() => 1), muted: tool === 'vocals' ? tracks.flatMap((track, i) => track.name === 'Vocals' ? [i] : []) : [], solo: null };
}
export function effectiveGains(mix: MixState): number[] {
  return mix.volumes.map((volume, i) => mix.muted.includes(i) || (mix.solo !== null && mix.solo !== i) ? 0 : Math.max(0, Math.min(1.5, volume)));
}
/** Mix only the current block; never allocate a second complete recording. */
export function mixBlock(tracks: Float32Array[][], gains: number[]): Float32Array[] {
  const channels = tracks[0].map(channel => new Float32Array(channel.length));
  for (let t = 0; t < tracks.length; t++) for (let c = 0; c < channels.length; c++) {
    const input = tracks[t][c];
    for (let i = 0; i < input.length; i++) channels[c][i] += input[i] * gains[t];
  }
  return channels;
}
