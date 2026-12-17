import { useLayoutEffect, useRef, type MouseEventHandler, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, Check, CloudArrowDown, Cpu, Download, Drum, FileAudio, FilmStrip, Guitar, HardDrive, Mic2, Piano, ShieldCheck, Split, YoutubeLogo } from './icons';
import { SEPARATION_PROFILE } from '../core/settings';
import { MODELS } from '../models/registry';
import { BINARY_BYTES } from '../inference/runtime';
import { ExplainSources } from './ExplainSources';
import demo from './stem-demo-peaks.json';
import './explain.css';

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
const overlap = Math.round(SEPARATION_PROFILE.overlap * 100);
const windowSeconds = (MODELS.stems.samples / MODELS.stems.sampleRate).toFixed(1);

const stemPeaks = demo.peaks.map(lane => lane.filter((_, index) => index % 2 === 0));
const mixPeaks = stemPeaks[0].map((_, index) => Math.hypot(...stemPeaks.map(lane => lane[index])) / Math.sqrt(stems.length));

function Signal({ peaks }: { peaks: number[] }) {
  const path = peaks.map((peak, index) => {
    const height = Math.max(0.75, peak * 0.15);
    return `M${index * 4 + 2} ${16 - height}v${height * 2}`;
  }).join('');
  return <svg aria-hidden="true" viewBox={`0 0 ${peaks.length * 4} 32`} preserveAspectRatio="none">
    <path d={path} stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
  </svg>;
}

function SeparationGraphic() {
  return <figure className="explain-signal-figure" aria-labelledby="signal-caption">
    <div className="explain-signal-input">
      <span><AudioLines size={20} aria-hidden="true" />Original mix</span>
      <Signal peaks={mixPeaks} />
    </div>
    <div className="explain-signal-route"><ArrowDown size={15} aria-hidden="true" /><span>HTDemucs</span><ArrowDown size={15} aria-hidden="true" /></div>
    <ul className="explain-signal-stems">
      {stems.map(({ name, icon: Icon, tone }, index) => <li key={tone} className={`explain-signal-${tone}`}>
        <Icon size={18} aria-hidden="true" /><strong>{name}</strong><Signal peaks={stemPeaks[index]} />
      </li>)}
    </ul>
    <figcaption id="signal-caption">Illustration of one mix becoming four stem estimates.</figcaption>
  </figure>;
}

function BrowserSection() {
  return <section id="browser" className="explain-section" aria-labelledby="browser-heading">
    <div className="explain-section-intro">
      <h2 id="browser-heading">Getting the model into your browser</h2>
      <p>A desktop model is a big download, and running it takes memory. We load it only when separation needs it, keep a verified copy when browser storage allows, and run the work in a background thread so the page can stay responsive.</p>
    </div>
    <div className="explain-browser-grid">
      <figure className="explain-panel explain-architecture" aria-labelledby="architecture-caption">
        <figcaption id="architecture-caption">From model host to your device</figcaption>
        <div className="explain-host">
          <CloudArrowDown size={24} aria-hidden="true" />
          <div><strong>Hugging Face</strong><span>Serves a fixed version of the trained model</span></div>
        </div>
        <div className="explain-transfer"><ArrowDown size={16} aria-hidden="true" />Model file downloaded when needed</div>
        <div className="explain-device">
          <h3><ShieldCheck size={18} aria-hidden="true" /> Inside your browser</h3>
          <ol>
            <li><HardDrive size={22} aria-hidden="true" /><div><strong>Verify &amp; cache</strong><span>Check the file’s size and digital fingerprint before use. Save it for later runs where possible.</span></div></li>
            <li><Cpu size={22} aria-hidden="true" /><div><strong>Connect model and runner</strong><span>ONNX Runtime Web loads the trained model and runs its calculations on your device.</span></div></li>
            <li><FileAudio size={22} aria-hidden="true" /><div><strong>Pass in your audio</strong><span>The browser decodes the recording and hands audio samples to the model in short sections.</span></div></li>
          </ol>
        </div>
      </figure>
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
    <ol className="explain-steps">
      <li><FileAudio size={25} aria-hidden="true" /><h3>Read two views of the sound</h3><p>The model sees a waveform, which shows how the signal changes over time, and a spectrogram, which shows which frequencies are active at each moment.</p></li>
      <li><Split size={25} aria-hidden="true" /><h3>Estimate the tracks</h3><p>Patterns such as sustained vocal notes and short drum hits give the model clues. The browser combines the model’s two predictions into playable audio for each stem.</p></li>
      <li><AudioLines size={25} aria-hidden="true" /><h3>Join the sections</h3><p>Neighbouring sections share a slice of audio. Blending those shared edges helps smooth the joins and rebuilds full-length tracks that line up with the original.</p></li>
    </ol>
    <figure className="explain-panel explain-overlap" aria-labelledby="overlap-caption">
      <div>
        <figcaption id="overlap-caption">Why the sections overlap</figcaption>
        <p>HTDemucs works in roughly {windowSeconds}-second windows. Each new window reuses the last {overlap}% of the previous one.</p>
      </div>
      <div className="explain-timeline">
        <div className="explain-timeline-windows" aria-hidden="true">
          <span>Window A</span><span>Window B</span><span>Window C</span>
        </div>
        <div className="explain-timeline-key"><span><i aria-hidden="true" />{overlap}% shared edge</span><span>Time <ArrowRight size={15} aria-hidden="true" /></span></div>
      </div>
    </figure>
    <div className="explain-notes">
      <div><h3>Where the karaoke track comes from</h3><p>Vocal Remover subtracts the estimated vocals from the original mix to make a backing track. A little voice can remain, and instruments that overlap with it can be affected.</p></div>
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
    <div className="explain-youtube-grid">
      <article className="explain-panel explain-download-path">
        <header><FileAudio size={26} aria-hidden="true" /><div><h3>MP3</h3><p>Audio only</p></div></header>
        <ol>
          <li><YoutubeLogo size={19} aria-hidden="true" /><div><strong>Stemify sends the link to Samplecut</strong><p>Samplecut retrieves the audio and converts it into an MP3.</p></div></li>
          <li><Download size={19} aria-hidden="true" /><div><strong>Stemify streams the MP3 back</strong><p>The browser adds the video thumbnail as cover art when you save the MP3. You can also bring the audio into the studio.</p></div></li>
        </ol>
        <a href="https://samplecut.app/developers" target="_blank" rel="noopener noreferrer">Samplecut <ArrowUpRight size={15} aria-hidden="true" /></a>
      </article>
      <article className="explain-panel explain-download-path">
        <header><FilmStrip size={26} aria-hidden="true" /><div><h3>MP4</h3><p>Picture and sound</p></div></header>
        <ol>
          <li><YoutubeLogo size={19} aria-hidden="true" /><div><strong>The browser looks up the link with Prexzy</strong><p>Stemify selects a YouTube-hosted MP4 that already contains the picture and soundtrack together.</p></div></li>
          <li><Check size={19} aria-hidden="true" /><div><strong>Stemify streams it and the browser checks it</strong><p>The browser verifies both tracks and the duration, then saves the existing MP4 directly.</p></div></li>
        </ol>
        <a href="https://docs.prexzyapis.com/" target="_blank" rel="noopener noreferrer">Prexzy APIs <ArrowUpRight size={15} aria-hidden="true" /></a>
      </article>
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
