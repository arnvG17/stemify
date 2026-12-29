import { ArrowUpRight, CodeXml } from './icons';
import { MDX_VOCALS_MODEL, MOBILE_VOCALS_MODEL, SPLEETER_MODELS, MODELS } from '../models/registry';

const projects = [
  {
    title: 'Audio processing',
    description: 'The model and signal-processing libraries behind the three tools.',
    items: [
      ['HTDemucs / Demucs', 'facebookresearch/demucs', 'The source-separation model that estimates vocals, drums, bass and other instruments.'],
      ['Spleeter', 'deezer/spleeter', 'Two models estimate the voice and backing track on phones and tablets.'],
      ['Open-Unmix', 'sigsep/open-unmix-pytorch', 'A smaller vocal model for low-memory devices and recovery.'],
      ['Demucs Web', 'timcsy/demucs-web', 'Browser FFT, spectrogram preparation and reconstruction helpers used around the model.'],
      ['ONNX Runtime Web', 'microsoft/onnxruntime', 'Runs the converted separation model on your device through WebGPU or CPU/WebAssembly.'],
      ['Essentia.js', 'MTG/essentia.js', 'The browser interface used for BPM and musical-key detection.'],
      ['Essentia', 'MTG/essentia', 'The audio-analysis library underneath Essentia.js.'],
      ['Signalsmith Stretch', 'Signalsmith-Audio/signalsmith-stretch', 'Changes tempo and pitch independently using a WebAssembly audio kernel.'],
    ],
  },
  {
    title: 'Interface, files & exports',
    description: 'The projects that support the workspace and handle files in your browser.',
    items: [
      ['React / React DOM', 'react/react', 'Renders the interface and keeps controls in sync with the current song and mixer.'],
      ['music-metadata', 'Borewit/music-metadata', 'Reads audio-file metadata before processing.'],
      ['Browser ID3 Writer', 'egoroof/browser-id3-writer', 'Embeds the YouTube video thumbnail as front-cover artwork in downloaded MP3 files.'],
      ['hash-wasm', 'Daninet/hash-wasm', 'Checks model downloads against their pinned SHA-256 fingerprint.'],
      ['wasm-media-encoders / LAME', 'arseneyr/wasm-media-encoders', 'Encodes MP3 audio in a local worker. WAV and MP3 are downloaded as individual audio files.'],
      ['Phosphor', 'phosphor-icons/react', 'Provides the duotone audio and interface icons selected from the 21st.dev catalogue.'],
      ['Lenis', 'darkroomengineering/lenis', 'Smooths desktop scrolling while preserving native touch and reduced-motion behavior.'],
      ['Motion', 'motiondivision/motion', 'Animates the selected-file card with reduced-motion support.'],
    ],
  },
  {
    title: 'Build, tests & deployment',
    description: 'Tools used to develop, verify and publish StemFI.',
    items: [
      ['Vite', 'vitejs/vite', 'Builds the browser application and serves the development preview.'],
      ['Vite React plugin', 'vitejs/vite-plugin-react', 'Connects the React application to the Vite build.'],
      ['TypeScript', 'microsoft/TypeScript', 'Checks the application’s code types during the build.'],
      ['Playwright', 'microsoft/playwright', 'Tests the interface and real audio workflows in a browser.'],
      ['Vitest', 'vitest-dev/vitest', 'Runs unit and helper integration checks.'],
      ['Cloudflare CLI', 'cloudflare/cf', 'Publishes the built website to Cloudflare Workers Static Assets.'],
    ],
  },
];

export function ExplainSources() {
  const model = MODELS.stems;
  return <section id="sources" className="explain-section explain-sources" aria-labelledby="projects-heading">
    <h2 id="projects-heading">Models, code &amp; credits</h2>
    <p>Browse the exact model versions and the projects that make the studio work.</p>
    <ul className="explain-model-links">
      {[model, MOBILE_VOCALS_MODEL, MDX_VOCALS_MODEL, ...SPLEETER_MODELS].map(asset => <li key={asset.id}>
        <a href={`https://huggingface.co/${asset.repo}/tree/${asset.revision}`} target="_blank" rel="noopener noreferrer">{asset.name} <ArrowUpRight size={15} aria-hidden="true" /></a>
      </li>)}
    </ul>
    <details>
      <summary>HTDemucs version &amp; verification</summary>
      <dl><dt>File</dt><dd><code>{model.file}</code></dd><dt>Revision</dt><dd><code>{model.revision}</code></dd><dt>SHA-256</dt><dd><code>{model.sha256}</code></dd></dl>
    </details>
    {projects.map(group => <details key={group.title}>
      <summary>{group.title}</summary>
      <p>{group.description}</p>
      <ul className="explain-source-grid">{group.items.map(([name, repository, description]) => <li key={repository}>
        <a href={`https://github.com/${repository}`} target="_blank" rel="noopener noreferrer">
          <strong>{name} <ArrowUpRight size={14} aria-hidden="true" /></strong>
          <span>{description}</span>
          <small><CodeXml size={13} aria-hidden="true" />{repository}</small>
        </a>
      </li>)}</ul>
    </details>)}
    <p className="explain-caption"><a href="/licenses/README.txt" target="_blank" rel="noopener noreferrer">MP3 &amp; font license notices</a> · <a href="https://developers.cloudflare.com/workers/static-assets/" target="_blank" rel="noopener noreferrer">Cloudflare hosting</a></p>
  </section>;
}
