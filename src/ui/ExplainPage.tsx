import { useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, Drum, Guitar, Mic2, Piano, ShieldCheck } from './icons';
import { MODELS } from '../models/registry';
import { BINARY_BYTES } from '../inference/runtime';
import { ExplainSources } from './ExplainSources';
import { BrowserPipeline, SeparationPipeline, SignalInspector, OverlapDiagram, SampleWave, YouTubePipeline } from './ExplainDiagrams';
import { SoundLab, MixingLab, LearningLab } from './ExplainLabs';
import sample from './explain-signal-data.json';
import './explain.css';
import './explain-diagrams.css';
import './explain-lessons.css';

const chapters = [
  { id: 'sound', title: 'Sound & samples' },
  { id: 'frequency', title: 'Mixtures & frequency' },
  { id: 'learning', title: 'How models learn' },
  { id: 'separation', title: 'Stem separation' },
  { id: 'browser', title: 'The browser model' },
  { id: 'youtube', title: 'YouTube downloads' },
  { id: 'sources', title: 'Models & credits' },
];

const stems = [
  { name: 'Vocals', icon: Mic2, tone: 'vocals' },
  { name: 'Drums', icon: Drum, tone: 'drums' },
  { name: 'Bass', icon: Guitar, tone: 'bass' },
  { name: 'Other instruments', icon: Piano, tone: 'other' },
];

const modelSizes = [
  { name: 'HTDemucs', use: 'Four individual stems', bytes: MODELS.stems.bytes },
  { name: 'Studio vocals', use: 'Vocals and instrumental on phone or desktop', bytes: MODELS.vocals.bytes },
  { name: 'ONNX Runtime Web', use: 'GPU and four-stem WebAssembly engine', bytes: BINARY_BYTES },
  { name: 'CPU vocal runtime', use: 'Smaller engine for vocal separation on CPU', bytes: 14848852 },
];

function Chapter({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={id} className="lesson-chapter explain-section" aria-labelledby={`${id}-heading`}>
    <header className="lesson-chapter-header">
      <div className="lesson-chapter-index">Chapter {chapters.findIndex(chapter => chapter.id === id) + 1}</div>
      <h2 id={`${id}-heading`}>{title}</h2>
    </header>
    {children}
  </section>;
}

function SelfCheck({ question, children }: { question: string; children: ReactNode }) {
  return <details className="lesson-check"><summary>{question}</summary><div>{children}</div></details>;
}

function SoundSection() {
  return <Chapter id="sound" title="Sound is a signal that changes over time">
    <div className="lesson-prose">
      <p>When a singer makes a note, or a drum is struck, the surrounding air moves back and forth. A microphone measures those changes. The shape you get when you plot them is called a <strong>waveform</strong>.</p>
      <p>Two things describe a simple wave. <strong>Frequency</strong> tells us how many times it repeats in one second, measured in hertz (Hz). <strong>Amplitude</strong> tells us how large the movement is. We hear these as pitch and, roughly, loudness.</p>
    </div>
    <SoundLab />
    <div className="lesson-prose">
      <h3>How a song becomes numbers</h3>
      <p>A computer measures the wave at regular intervals. Each measurement is a <strong>sample</strong>. Stemify's main separation model expects 44,100 samples each second for each of the two stereo channels. A three-minute song therefore contains almost eight million measurements per channel.</p>
    </div>
    <SelfCheck question="What changes if you increase frequency but keep the amplitude the same?">The cycles get closer together and the pitch rises. The wave's height stays the same.</SelfCheck>
  </Chapter>;
}

function FrequencySection() {
  return <Chapter id="frequency" title="A song is many waves added together">
    <div className="lesson-prose">
      <p>Imagine a microphone in a room with a singer and a guitarist. Both create air movements at the same time. The microphone records their <strong>combined</strong> movement, one value at each instant. A finished song is a similar mixture of many sounds.</p>
    </div>
    <div className="lesson-formula" aria-label="Mix equals voice plus drums plus bass plus other instruments"><span>Mixed song</span><b>=</b><span className="formula-vocals">Vocals</span><b>+</b><span className="formula-drums">Drums</span><b>+</b><span className="formula-bass">Bass</span><b>+</b><span>Other</span></div>
    <div className="lesson-prose"><p>The challenge is to reverse that addition. We can start by looking at the pitches inside the mixture. A <strong>Fourier transform</strong> gives us a frequency spectrum showing how much energy is present at different frequencies.</p></div>
    <MixingLab />
    <div className="lesson-prose">
      <h3>Real music changes from moment to moment</h3>
      <p>Take many short frequency measurements in sequence and place them side by side. The resulting picture is a <strong>spectrogram</strong>. Time runs across the image and pitch runs up the image. Bright areas show stronger sound at that time and frequency.</p>
      <p>Compare the drums and bass below. Drums produce brief bursts across frequencies. Bass tends to create longer, lower bands. Vocals often form several moving bands. Those patterns give a model clues about which sound produced the recording.</p>
    </div>
    <SignalInspector />
    <SelfCheck question="Can a frequency spectrum always tell two instruments apart?">No. Two sources can produce energy at the same frequencies. The model needs other clues, such as their timing, surrounding notes and changing shape.</SelfCheck>
  </Chapter>;
}

function LearningSection() {
  return <Chapter id="learning" title="How does a model learn to recognise a voice?">
    <div className="lesson-prose">
      <p>Because several instruments can share the same frequencies, separation is an estimation problem. To teach a model, researchers start with recordings where the original vocals, drums, bass and other tracks are already known. They mix them together and ask the model to predict those individual tracks.</p>
      <p>A neural network contains adjustable numbers called <strong>weights</strong>. Given an example, it makes a guess. The difference between its guess and the known answer is the error. Training repeatedly adjusts the weights to reduce that error across many examples. After training, those weights can be saved and reused.</p>
    </div>
    <LearningLab />
    <SelfCheck question="Does Stemify need to train the model on each song you upload?">The model has already learned its weights during training. Stemify loads those saved weights and asks the model to estimate the sources in your new recording. This is called inference.</SelfCheck>
  </Chapter>;
}

function SeparationGraphic() {
  const [mode, setMode] = useState<'all' | 'karaoke' | 'vocals'>('all');
  return <figure className="explain-signal-figure lesson-stem-figure" aria-labelledby="signal-caption">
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
    <figcaption id="signal-caption" aria-live="polite">{mode === 'all' ? 'Four illustrative source tracks.' : mode === 'karaoke' ? 'The vocal track is excluded from the listening mix.' : 'Only the vocal track remains in the listening mix.'}</figcaption>
  </figure>;
}

function SeparationSection() {
  return <Chapter id="separation" title="How the model separates a song">
    <div className="lesson-prose">
      <p>The four-stem tool uses <strong>Hybrid Transformer Demucs (HTDemucs)</strong>. It examines the waveform as well as the spectrogram. Each view has clues the other might miss.</p>
      <ol className="lesson-numbered">
        <li><strong>Encode.</strong> The network extracts useful sound patterns from both views and represents them in smaller groups of learned features.</li>
        <li><strong>Share context.</strong> A transformer helps the two branches exchange information and consider how sounds relate across the recording.</li>
        <li><strong>Decode.</strong> The network makes predictions for each source. Stemify turns the predicted frequency data into sound and combines it with the waveform prediction.</li>
      </ol>
      <p className="lesson-reference"><a href="https://arxiv.org/abs/2211.08553" target="_blank" rel="noopener noreferrer">HTDemucs research paper <ArrowUpRight size={14} aria-hidden="true" /></a></p>
    </div>
    <div className="lesson-prose"><p>Vocal Remover uses Kim Vocal 2 at 44.1 kHz on desktop. Phones use Open-Unmix by default and keep tracks at 22.05 kHz to reduce memory use. The diagram below shows the four-stem HTDemucs model.</p></div>
    <SeparationPipeline />
    <div className="lesson-prose"><h3>Why split a long song into short windows?</h3><p>Processing all the samples at once would require much more memory. Stemify sends about 7.8 seconds to HTDemucs at a time. It overlaps the windows so two neighbouring predictions can be blended at their shared boundary, reducing abrupt changes when the full tracks are stitched together.</p></div>
    <OverlapDiagram />
    <div className="lesson-result-grid">
      <div className="lesson-prose"><h3>How karaoke is made</h3><p>The vocal estimate is taken away from the original mix. The remaining sound becomes the backing track.</p><div className="lesson-compact-formula"><strong>Song − Vocals</strong><ArrowRight size={19} aria-hidden="true" /><strong>Backing track</strong></div><p>Separation is an estimate. If two sounds overlap in difficult ways, some voice may remain or some instruments may be affected.</p><p>You can also change the speed or pitch of a song with the separate BPM &amp; Key tool, which analyses and transforms the audio on your device.</p></div>
      <SeparationGraphic />
    </div>
    <SelfCheck question="Why can a separated instrumental still contain a trace of the singer?">The model predicts the vocal signal from a finished mix. When its estimate is incomplete, some of the vocal energy remains after subtraction.</SelfCheck>
  </Chapter>;
}

function BrowserSection() {
  return <Chapter id="browser" title="Getting the model into your browser">
    <div className="lesson-prose">
      <p>The usual way to offer an AI tool on a website is to send the data to a server that runs the model. That approach would require server processing and uploading the song. We wanted your browser to do the separation itself.</p>
      <p>To achieve that, two things must be available on your device.</p>
    </div>
    <dl className="lesson-two-pieces"><div><dt>The model file (.onnx)</dt><dd>Describes the math operations and contains the weights learned during training. ONNX is a portable format for models.</dd></div><div><dt>The execution engine</dt><dd>ONNX Runtime Web reads the model file and performs its calculations using your device.</dd></div></dl>
    <div className="lesson-prose"><p>Both are large. The model is hosted upstream on Hugging Face and downloaded only when separation is needed. Stemify hosts the smaller browser engine separately. The larger GPU and four-stem WebAssembly engine is split into two pieces to fit the hosting limits. The browser joins and verifies the pieces before use. CPU vocal separation uses a smaller engine served in one file.</p></div>
    <figure className="explain-panel explain-size-chart lesson-download-sizes" aria-labelledby="size-caption">
      <figcaption id="size-caption">How much needs to be downloaded?</figcaption>
      <ul>{modelSizes.map(model => <li key={model.name}>
        <div><strong>{model.name}</strong><span>{Math.round(model.bytes / 1024 ** 2)} MiB</span></div>
        <div className="explain-size-track" aria-hidden="true"><span style={{ width: `${model.bytes / MODELS.stems.bytes * 100}%` }} /></div>
        <p>{model.use}</p>
      </li>)}</ul>
      <p className="explain-caption">Approximate file sizes. Running a model also needs memory for the song, calculations, and separated tracks.</p>
    </figure>
    <div className="lesson-prose"><h3>How the pieces connect</h3><p>A background browser thread, called a Web Worker, prepares the model and feeds audio into it. The engine can use the GPU through WebGPU, or the CPU through WebAssembly. The browser stores verified model weights locally where possible so a second song can reuse them.</p></div>
    <BrowserPipeline />
    <SelfCheck question="What gets sent to the internet when you separate a file from your computer?">The site and model files may be downloaded to your browser. The selected recording and the separated tracks remain on your device during the separation workflow.</SelfCheck>
  </Chapter>;
}

function YouTubeSection() {
  return <Chapter id="youtube" title="Where YouTube downloads come from">
    <div className="lesson-prose">
      <p>A YouTube link is an address for a video page. An MP3 or MP4 is a file containing media data. To get that file, Stemify needs a service that resolves the link, retrieves the media and returns its bytes.</p>
      <p>Playing an embedded video and reading its file bytes are different permissions in a browser. Other websites can limit which apps are allowed to read their responses. Stemify uses its Cloudflare Worker to relay media through a controlled download endpoint, while the browser assembles and checks the file.</p>
    </div>
    <div className="lesson-format-comparison">
      <div><h3>MP3</h3><p>Contains the audio signal in a compressed audio format. Stemify retrieves an available audio stream and encodes MP3 locally on your device.</p><div className="lesson-media-track audio-track"><AudioLines size={18} aria-hidden="true" /> Audio</div></div>
      <div><h3>MP4</h3><p>A container that can hold several streams of media. Prexzy returns possible media addresses. Stemify selects a compatible MP4 with a video track and an audio track, then retrieves the file from YouTube's media server.</p><div className="lesson-media-track video-track">Picture frames</div><div className="lesson-media-track audio-track"><AudioLines size={18} aria-hidden="true" /> Audio</div></div>
    </div>
    <YouTubePipeline />
    <div className="explain-provider-links"><a href="https://docs.prexzyapis.com/" target="_blank" rel="noopener noreferrer">Prexzy APIs <ArrowUpRight size={15} aria-hidden="true" /></a></div>
    <div className="lesson-prose"><h3>What happens once the download arrives?</h3><p>For an MP3 download, Stemify can attach the video's thumbnail as cover art. For MP4, it checks the completed file for both media tracks and a valid duration before offering it to save. If you import audio into the studio and start a separation, the local model workflow begins.</p></div>
    <p className="explain-privacy"><ShieldCheck size={23} aria-hidden="true" /><span><strong>What leaves your device?</strong> The retrieval service receives the public YouTube link. Samplecut can receive the same link if the main MP3 service or phone conversion fails. Desktop separation stays on your device. Phones also work locally unless you allow server help and Automatic needs it. If available, this sends your recording through Cloudflare to Vercel. Finished server tracks expire after five minutes or when you reload.</span></p>
    <SelfCheck question="Does saving a YouTube MP4 require the separation model?">The download workflow retrieves and checks the complete video file. The separation model is only needed when you ask Stemify to isolate parts of a song.</SelfCheck>
  </Chapter>;
}

function ChapterNavigation() {
  const [active, setActive] = useState(location.hash.slice(1) || 'sound');
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const threshold = Math.min(180, innerHeight / 3);
      const current = chapters.filter(chapter => (document.getElementById(chapter.id)?.getBoundingClientRect().top ?? Infinity) <= threshold).at(-1);
      setActive(current?.id ?? 'sound');
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    const nav = navigation.current;
    const link = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!nav || !link || nav.scrollWidth <= nav.clientWidth) return;
    const bounds = nav.getBoundingClientRect();
    const selected = link.getBoundingClientRect();
    if (selected.left < bounds.left) nav.scrollLeft += selected.left - bounds.left;
    else if (selected.right > bounds.right) nav.scrollLeft += selected.right - bounds.right;
  }, [active]);
  return <aside className="lesson-sidebar"><div className="lesson-sidebar-heading">How Stemify works <span>From sound to separation</span></div><nav ref={navigation} data-lenis-prevent aria-label="Lesson chapters">
    {chapters.map((chapter, index) => <a key={chapter.id} href={`#${chapter.id}`} aria-current={active === chapter.id ? 'location' : undefined} onClick={() => setActive(chapter.id)}><span aria-hidden="true">{index + 1}</span>{chapter.title}</a>)}
  </nav></aside>;
}

export function ExplainPage({ themeButton, returnHref, onReturn }: { themeButton: ReactNode; returnHref: string; onReturn: MouseEventHandler<HTMLAnchorElement> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const section = document.getElementById(location.hash.slice(1));
    if (section) section.scrollIntoView();
    else window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  return <div className="explain-page explain-course">
    <header className="topbar explain-topbar">
      <a className="brand" href="/"><span className="brand-mark"><AudioLines size={23} aria-hidden="true" /></span>Stemify</a>
      <div className="explain-topbar-actions">{themeButton}<a className="explain-return" href={returnHref} onClick={onReturn}><ArrowLeft size={17} aria-hidden="true" />Back to Stemify</a></div>
    </header>
    <div className="lesson-layout">
      <ChapterNavigation />
      <main className="explain-content lesson-content">
        <div className="lesson-intro">
          <h1 ref={heading} tabIndex={-1}>How Stemify <em>works.</em></h1>
          <p>Understand what happens to a song from the moment it becomes a digital signal to the moment you hear its separated tracks. Work through the lessons, experiment with the graphs, and explore how Stemify runs the model directly in your browser.</p>
          <a href="#sound" className="lesson-start">Start with sound <ArrowDown size={19} aria-hidden="true" /></a>
        </div>
        <SoundSection />
        <FrequencySection />
        <LearningSection />
        <SeparationSection />
        <BrowserSection />
        <YouTubeSection />
        <ExplainSources />
      </main>
    </div>
  </div>;
}
