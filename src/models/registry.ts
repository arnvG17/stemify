export interface ModelDescriptor {
  id: string; name: string; repo: string; revision: string; file: string; bytes: number; sha256: string;
  sampleRate: number; samples: number; stems: string[]; vocalOnly: boolean; graph: 'waveform' | 'spectrogram';
}
export const STUDIO_VOCALS_MODEL = {
  id: 'kim-vocal2-44k-128-v1', name: 'Studio vocals',
  repo: 'aaatmy/uvr-mdx-net-onnx', revision: '1d1cf7c799e578a6ba1167c6ecbb010fe4c92649', file: 'Kim_Vocal_2.onnx',
  bytes: 66759214, sha256: 'ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b',
  sampleRate: 44100, samples: 122368, stems: ['Vocals', 'Instrumental'], vocalOnly: true, graph: 'spectrogram',
} satisfies ModelDescriptor;

const shared = { sampleRate: 44100, samples: 343980, stems: ['Drums', 'Bass', 'Other', 'Vocals'], graph: 'spectrogram' as const,
  repo: 'timcsy/demucs-web-onnx', revision: '92e33df61cfc9eb820272aaa62d2ef6dcf4d950d', file: 'htdemucs_embedded.onnx', bytes: 180534758,
  sha256: 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077' };
export const MODELS: Record<'stems' | 'vocals', ModelDescriptor> = {
  stems: {
    ...shared, id: 'htdemucs-spectral-v1', name: 'HTDemucs · 4 stems', vocalOnly: false,
  },
  vocals: STUDIO_VOCALS_MODEL,
};
export function modelUrl(model: ModelDescriptor): string {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${model.file}`;
}
