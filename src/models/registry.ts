export interface ModelAsset {
  id: string; name: string; repo: string; revision: string; file: string; bytes: number; sha256: string;
}
export interface ModelDescriptor extends ModelAsset {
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
  vocals: {
    ...shared, id: 'htdemucs-spectral-vocals-v1', name: 'HTDemucs · Vocal pair', vocalOnly: true,
  },
};
export const MOBILE_VOCALS_MODEL = {
  id: 'umxhq-mobile-vocals-v1', name: 'Open-Unmix · Vocals', repo: 'MixDirective/open-unmix-umxhq-vocals-onnx',
  revision: 'e06097d3193a4c3168b5ddd2a479a680b1176c16', file: 'model.onnx', bytes: 35623512,
  sha256: 'f27742bb52b24cb039614dc76d0764e279df3eb2a9d6daa82c6daee3369ec747',
} satisfies ModelAsset;
export const MDX_VOCALS_MODEL = {
  id: 'mdx23c-vocals-v1', name: 'MDX23C · Vocals', repo: 'urktv/urktv-separation',
  revision: '93e25bf6c6b83d1a919caef7d60327c6e6740200', file: 'urktv-sep-fast-v2.onnx', bytes: 24030061,
  sha256: '4bd8a2a9aa6555f1e71258415b0e888baa36ac6a8fd33ac87db7354e4d33e6dc',
} satisfies ModelAsset;
const spleeter = { repo: 'csukuangfj/sherpa-onnx-spleeter-2stems', revision: '7001ba316a615cacddb3f9ef3ec416661a277e26' };
export const SPLEETER_MODELS = [
  { ...spleeter, id: 'spleeter-vocals-v1', name: 'Spleeter vocals', file: 'vocals.onnx', bytes: 39318336,
    sha256: 'bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97' },
  { ...spleeter, id: 'spleeter-accompaniment-v1', name: 'Spleeter backing', file: 'accompaniment.onnx', bytes: 39318343,
    sha256: '671ace17acd3720674a2bc14de32ac6292453dec20d9eb0ba4255d4ad8e3d8c0' },
] as const satisfies readonly ModelAsset[];
export function modelUrl(model: ModelAsset): string {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${model.file}`;
}
