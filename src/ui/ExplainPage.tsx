import { useLayoutEffect, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowUpRight, AudioLines, Drum, Guitar, Mic2, Piano, ShieldCheck } from './icons';
import { MODELS } from '../models/registry';
import { BINARY_BYTES } from '../inference/runtime';
import { ExplainSources } from './ExplainSources';
import { BrowserPipeline, SeparationPipeline, OverlapDiagram, SampleWave, YouTubePipeline } from './ExplainDiagrams';
import sample from './explain-signal-data.json';
import './explain.css';
import './explain-diagrams.css';

const stems = [
  { name: 'Vocals', icon: Mic2, tone: 'vocals' },
  { name: 'Drums', icon: Drum, tone: 'drums' },
  { name: 'Bass', icon: Guitar, tone: 'bass' },
  { name: 'Other instruments', icon: Piano, tone: 'other' },
];
const modelSizes = [
  { name: 'HTDemucs', use: 'Four stems or a vocal pair', bytes: MODELS.stems.bytes },
  { name: 'ONNX Runtime Web', use: 'WebAssembly engine that runs the model', bytes: BINARY_BYTES },
];
function SeparationGraphic() {
  const [mode, setMode] = useState<'all' | 'karaoke' | 'vocals'>('all');
  return <figure className="explain-signal-figure" aria-labelledby="signal-caption">
    <div className="explain-signal-input">
      <span><AudioLines size={20} aria-hidden="true" />Original mix</span>
      <SampleWave peaks={sample.signals[0].peaks} normalize />
    </div>
    <div className="explain-signal-route"><ArrowDown size={15} aria-hidden="true" /><span>HTDemucs</span><ArrowDown size={15} aria-hidden="true" /></div>
    <ul className="explain-signal-stems">
      {stems.map(({ name, icon: Icon, tone }, index) => {
        const muted = mode === 'karaoke' && index === 0 || mode === 'vocals' && index !== 0;
        return <li key={tone} className={`explain-signal-${tone}${muted ? ' is-muted' : ''}`}>
          <Icon size={18} aria-hidden="true" /><strong>{name}{muted && <span className="sr-only"> (muted)</span>}</strong><SampleWave peaks={sample.signals[index + 1].peaks} normalize />
        </li>;
      })}
    </ul>
    <div className="diagram-choices hero-mix-choices" role="group" aria-label="Illustrated stem mix">
      <button type="button" aria-pressed={mode === 'all'} onClick={() => setMode('all')}>All stems</button>
      <button type="button" aria-pressed={mode === 'karaoke'} onClick={() => setMode('karaoke')}>Karaoke</button>
      <button type="button" aria-pressed={mode === 'vocals'} onClick={() => setMode('vocals')}>Vocals only</button>
    </div>
    <figcaption id="signal-caption" aria-live="polite">{mode === 'all' ? 'A finished song becomes four source estimates.' : mode === 'karaoke' ? 'The vocal estimate is removed to leave the backing track.' : 'The voice is isolated while the other sources are muted.'}</figcaption>
  </figure>;
}

function BrowserSection() {
  return <section id="browser" className="explain-section" aria-labelledby="browser-heading">
    <div className="explain-section-intro">
      <h2 id="browser-heading">Getting the model into your browser</h2>
      <p>A desktop model is a big download, and running it takes memory. We load it only when separation needs it, keep a verified copy when browser storage allows, and run the work in a background thread so the page can stay responsive.</p>
    </div>
    <div className="explain-browser-grid">
      <BrowserPipeline />
      <figure className="explain-panel explain-size-chart" aria-labelledby="size-caption">
        <figcaption id="size-caption">What does the browser download?</figcaption>
        <ul>
          {modelSizes.map(model => <li key={model.name}>
            <div><strong>{model.name}</strong><span>{Math.round(model.bytes / 1024 ** 2)} MiB</span></div>
            <div className="explain-size-track" aria-hidden="true"><span style={{ width: `${model.bytes / MODELS.stems.bytes * 100}%` }} /></div>
            <p>{model.use}</p>
          </li>)}
        </ul>
        <p className="explain-caption">These are download sizes. Processing also needs room for the decoded song and its stems.</p>
      </figure>
    </div>
    <div className="explain-notes">
      <div><h3>GPU when available</h3><p>HTDemucs can use the graphics chip through WebGPU. When the GPU path is unavailable, Automatic can use the CPU through WebAssembly, which usually takes longer. The device check uses more conservative memory settings on phones and devices with limited memory.</p></div>
      <div><h3>Two pieces of the browser engine</h3><p>We split the runtime’s large WebAssembly file into two downloads to work around a hosting issue. The browser joins them and checks the fingerprint of the rebuilt file before loading it. The trained model comes from its own download.</p></div>
    </div>
  </section>;
}

function SeparationSection() {
  return <section id="separation" className="explain-section" aria-labelledby="separation-heading">
    <div className="explain-section-intro">
      <h2 id="separation-heading">How the model separates a song</h2>
      <p>A finished mix contains several sounds at once. HTDemucs learned from examples of mixed songs and their isolated parts. It uses those patterns to estimate the vocals, drums, bass and other instruments in your song.</p>
    </div>
    <SeparationPipeline />
    <OverlapDiagram />
    <div className="explain-notes">
      <div><h3>Where the karaoke track comes from</h3><p>Karaoke BGM subtracts the estimated vocals from the original mix to make a backing track. A little voice can remain, and instruments that overlap with it can be affected.</p></div>
      <div><h3>What happens after separation</h3><p>Preview or mix the results, then export WAV or MP3 from the browser. The separate BPM &amp; Key tool uses Essentia to read tempo and key and Signalsmith Stretch to change speed or pitch.</p></div>
    </div>
  </section>;
}

function YouTubeSection() {
  return <section id="youtube" className="explain-section" aria-labelledby="youtube-heading">
    <div className="explain-section-intro">
      <h2 id="youtube-heading">Where YouTube downloads come from</h2>
      <p>Start with a public YouTube link. MP3 and MP4 use different services to find the source, then Stemify streams the file to your browser. Separation runs only if you take the audio into a tool and start a split.</p>
    </div>
    <YouTubePipeline />
    <div className="explain-provider-links">
      <a href="https://samplecut.app/developers" target="_blank" rel="noopener noreferrer">Samplecut API <ArrowUpRight size={15} aria-hidden="true" /></a>
      <a href="https://docs.prexzyapis.com/" target="_blank" rel="noopener noreferrer">Prexzy APIs <ArrowUpRight size={15} aria-hidden="true" /></a>
    </div>
    <p className="explain-privacy"><ShieldCheck size={23} aria-hidden="true" /><span><strong>What leaves your device?</strong> YouTube links are shared with the lookup services. Files you choose from your device, the processing itself, and the resulting stems stay in your browser.</span></p>
  </section>;
}

export function ExplainPage({ themeButton, returnHref, onReturn }: { themeButton: ReactNode; returnHref: string; onReturn: MouseEventHandler<HTMLAnchorElement> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const section = document.getElementById(location.hash.slice(1));
    if (section) section.scrollIntoView();
    else window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  return <div className="explain-page">
    <header className="topbar explain-topbar">
      <a className="brand" href="/"><span className="brand-mark"><AudioLines size={23} aria-hidden="true" /></span>Stemify</a>
      <div className="explain-topbar-actions">{themeButton}<a className="explain-return" href={returnHref} onClick={onReturn}><ArrowLeft size={17} aria-hidden="true" />Back to Stemify</a></div>
    </header>
    <main className="explain-content">
      <div className="explain-hero">
        <div className="explain-hero-copy">
          <h1 ref={heading} tabIndex={-1}>How Stemify <em>works.</em></h1>
          <p>Follow a song from its original mix to separate tracks, see how the model runs on your device, and trace where YouTube downloads come from.</p>
          <nav className="explain-index" aria-label="On this page">
            <a href="#browser">The browser model <ArrowDown size={15} aria-hidden="true" /></a>
            <a href="#separation">Stem separation <ArrowDown size={15} aria-hidden="true" /></a>
            <a href="#youtube">YouTube downloads <ArrowDown size={15} aria-hidden="true" /></a>
            <a href="#sources">Models &amp; credits <ArrowDown size={15} aria-hidden="true" /></a>
          </nav>
        </div>
        <SeparationGraphic />
      </div>
      <BrowserSection />
      <SeparationSection />
      <YouTubeSection />
      <ExplainSources />
    </main>
  </div>;
}
