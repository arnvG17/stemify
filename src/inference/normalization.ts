/** Reversible Demucs normalization, with a guard for stereo phase cancellation. */
export function normalization(channels: Float32Array[]): { mean: number; std: number } {
  const length = channels[0]?.length ?? 0;
  if (!length || channels.length !== 2 || channels.some(channel => channel.length !== length)) throw new Error('The model needs equally sized stereo channels.');
  let mean = 0;
  for (let i = 0; i < length; i++) {
    const left = channels[0][i], right = channels[1][i];
    if (!Number.isFinite(left) || !Number.isFinite(right)) throw new Error('This recording contains invalid audio samples. Re-export the audio and try again.');
    mean += (left + right) / 2;
  }
  mean /= length;
  let variance = 0, stereoEnergy = 0;
  for (let i = 0; i < length; i++) {
    variance += ((channels[0][i] + channels[1][i]) / 2 - mean) ** 2;
    stereoEnergy += ((channels[0][i] - mean) ** 2 + (channels[1][i] - mean) ** 2) / 2;
  }
  const monoStd = Math.sqrt(variance / Math.max(1, length - 1)), stereoStd = Math.sqrt(stereoEnergy / length);
  // Opposing stereo channels can average to silence despite carrying real audio.
  // Using 1e-8 in that case would amplify the model input by millions of times.
  return { mean, std: Math.max(1e-8, monoStd < stereoStd * 1e-4 ? stereoStd : monoStd) };
}
