/** Fixed shapes are part of this graph's contract, not adjustable inference settings. */
export function segmentStarts(length: number, size: number, overlap: number): number[] {
  if (length < 1 || size < 1 || overlap < 0 || overlap >= 1) throw new Error('Invalid segment dimensions.');
  const step = Math.max(1, Math.floor(size * (1 - overlap)));
  const starts = [0];
  while (starts[starts.length - 1] + size < length) starts.push(starts[starts.length - 1] + step);
  return starts;
}
export function transitionWindow(size: number, overlap: number): Float32Array {
  const window = new Float32Array(size).fill(1);
  const fade = Math.min(Math.floor(size / 2), Math.floor(size * overlap));
  for (let i = 0; i < fade; i++) {
    // Positive endpoints preserve the first/last input samples after weight division.
    const value = (i + 1) / (fade + 1);
    window[i] = value;
    window[size - 1 - i] = value;
  }
  return window;
}
export function makePeaks(channels: Float32Array[], count = 240): Float32Array {
  const length = channels[0]?.length ?? 0;
  const peaks = new Float32Array(count);
  for (let p = 0; p < count; p++) {
    const start = Math.floor(p * length / count), end = Math.floor((p + 1) * length / count);
    for (const channel of channels) for (let i = start; i < end; i++) peaks[p] = Math.max(peaks[p], Math.abs(channel[i]));
  }
  return peaks;
}
export function audioBytes(tracks: { channels: Float32Array[] }[]): number {
  return tracks.reduce((total, track) => total + track.channels.reduce((sum, c) => sum + c.byteLength, 0), 0);
}
