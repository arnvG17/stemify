import { ArrowUpRight, CodeXml } from './icons';
import { MODELS } from '../models/registry';

const projects = [
  {
    title: 'Audio processing',
    description: 'The model and signal-processing libraries behind the three tools.',
    items: [
      ['HTDemucs / Demucs', 'facebookresearch/demucs', 'The source-separation model that estimates vocals, drums, bass and other instruments.'],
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
    description: 'Tools used to develop, verify and publish Stemify.',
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

export function HowItWorks() {
  const model = MODELS.stems;
  const modelSource = `https://huggingface.co/${model.repo}/tree/${model.revision}`;
  return <div className="how-it-works">
    <p className="help-intro">Your browser decodes the audio, processes it on your device, and creates WAV or MP3 downloads. Here is what runs each part, with links to the original projects.</p>
    <button className="sources-jump" onClick={() => document.getElementById('projects-heading')?.scrollIntoView({ block: 'start' })}><CodeXml size={17} />Explore the {projects.reduce((count, group) => count + group.items.length, 0)} GitHub projects <ArrowUpRight size={15} /></button>
    <section className="processing-explainer" aria-labelledby="processing-heading">
      <h3 id="processing-heading">What happens to your audio</h3>
      <dl>
        <div><dt>Stem Splitter</dt><dd>HTDemucs runs through ONNX Runtime on your GPU, or on CPU when needed, to estimate vocals, drums, bass and other. Both engines use full precision, 44.1 kHz stereo and 25% overlap. The device check uses approximate memory signals, CPU cores and GPU features to choose conservative recording limits; it cannot guarantee every phone has enough memory.</dd></div>
        <div><dt>Vocal Remover</dt><dd>Uses the same model and device check. The instrumental is the original audio minus the aligned vocal estimate.</dd></div>
        <div><dt>BPM, tempo & pitch</dt><dd>Essentia detects BPM and key. Signalsmith Stretch changes tempo and pitch. Both run on your CPU through WebAssembly.</dd></div>
      </dl>
      <p>Individual stems keep their original levels. Download mix includes your stem levels, mute and solo. The listening volume only affects playback. WAV is 32-bit float; MP3 is 320 kbps at 44.1 kHz. Tempo changes refresh a short preview, and Download processes the full track. Audio stays on your device. The separation model downloads on first use, is verified, and is cached in your browser. Keep the tab open while processing.</p>
    </section>
    <section className="open-source-projects" aria-labelledby="projects-heading">
      <div className="sources-heading"><CodeXml size={22} /><div><h3 id="projects-heading">Open-source projects we use</h3><p>Every project below links directly to its GitHub repository.</p></div></div>
      <div className="model-source">
        <div><strong>The exact separation weights</strong><p>The converted HTDemucs weights come from this pinned Hugging Face revision. The model and browser-code sources are linked below.</p></div>
        <a href={modelSource} target="_blank" rel="noopener noreferrer">View model weights <ArrowUpRight size={15} /></a>
        <details><summary>Model version & verification</summary><dl><dt>File</dt><dd><code>{model.file}</code></dd><dt>Revision</dt><dd><code>{model.revision}</code></dd><dt>SHA-256</dt><dd><code>{model.sha256}</code></dd></dl></details>
      </div>
      {projects.map(group => <section className="source-group" key={group.title} aria-label={group.title}>
        <h4>{group.title}</h4><p>{group.description}</p>
        <ul className="source-grid">{group.items.map(([name, repository, description]) => <li key={repository}>
          <a className="source-card" href={`https://github.com/${repository}`} target="_blank" rel="noopener noreferrer">
            <span className="source-card-title"><strong>{name}</strong><ArrowUpRight size={15} aria-hidden="true" /></span>
            <span className="source-role">{description}</span>
            <span className="source-repository"><CodeXml size={13} aria-hidden="true" />{repository}</span>
          </a>
        </li>)}</ul>
      </section>)}
      <p className="source-notes">YouTube audio links are sent to <a href="https://samplecut.app/developers" target="_blank" rel="noopener noreferrer">Samplecut</a>; video links are looked up through <a href="https://docs.prexzyapis.com/" target="_blank" rel="noopener noreferrer">Prexzy APIs</a> from your browser. Downloads pass through this site. Both services may be temporarily unavailable. Uploaded files and audio processing stay on your device.</p>
      <p className="source-notes"><a href="/licenses/README.txt" target="_blank" rel="noopener noreferrer">MP3 & font license notices</a>. Hosted on <a href="https://developers.cloudflare.com/workers/static-assets/" target="_blank" rel="noopener noreferrer">Cloudflare Workers Static Assets</a>. Each project and model file retains its own terms; its source page provides the relevant license information.</p>
    </section>
  </div>;
}
