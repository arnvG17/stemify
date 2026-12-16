export interface ModelDescriptor {
  id: string; name: string; repo: string; revision: string; file: string; bytes: number; sha256: string;
  sampleRate: number; samples: number; stems: string[]; vocalOnly: boolean; graph: 'waveform' | 'spectrogram';
}
const shared = { sampleRate: 44100, samples: 343980, stems: ['Drums', 'Bass', 'Other', 'Vocals'], graph: 'spectrogram' as const,
  repo: 'timcsy/demucs-web-onnx', revision: '92e33df61cfc9eb820272aaa62d2ef6dcf4d950d', file: 'htdemucs_embedded.onnx', bytes: 180534758,
  sha256: 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077' };
export const MODELS: Record<'stems' | 'vocals', ModelDescriptor> = {
  stems: {
    ...shared, id: 'htdemucs-spectral-v1', name: 'HTDemucs · 4 stems', vocalOnly: false,
  },
  vocals: {
    ...shared, id: 'htdemucs-spectral-vocals-v1', name: 'HTDemucs · Vocal pair', vocalOnly: true,
  },
};
export function modelUrl(model: ModelDescriptor): string {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${model.file}`;
}
