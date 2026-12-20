import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, AudioLines, Check, CloudArrowDown, Cpu, Download, Drum, FileAudio, FilmStrip, Guitar, HardDrive, Mic2, Pause, Piano, Play, RotateCcw, ShieldCheck, Split, YoutubeLogo } from './icons';
import { MODELS } from '../models/registry';
import { SEPARATION_PROFILE } from '../core/settings';
import sample from './explain-signal-data.json';

type Step = { title: string; description: string };

function useWalkthrough(length: number) {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (active === length - 1) setPlaying(false);
      else setActive(active + 1);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [active, length, playing]);
  function select(index: number) {
    setPlaying(false);
    setActive(index);
  }
  function toggle() {
    if (!playing && active === length - 1) setActive(0);
    setPlaying(!playing);
  }
  return { active, playing, select, toggle };
}

type Walkthrough = ReturnType<typeof useWalkthrough>;

function WalkthroughControls({ flow, steps }: { flow: Walkthrough; steps: Step[] }) {
  const { active, playing, select, toggle } = flow;
  return <div className="diagram-footer">
    <div className="diagram-current" aria-live="polite">
      <span className="diagram-step-count">Step {active + 1} of {steps.length}</span>
      <h3>{steps[active].title}</h3>
      <p>{steps[active].description}</p>
    </div>
    <div className="diagram-transport">
      <button type="button" className="diagram-icon-button" title="Previous step" aria-label="Previous step" disabled={active === 0} onClick={() => select(active - 1)}><ArrowLeft size={19} aria-hidden="true" /></button>
      <button type="button" className="diagram-play" onClick={toggle}>{playing ? <Pause size={17} weight="fill" aria-hidden="true" /> : active === steps.length - 1 ? <RotateCcw size={17} aria-hidden="true" /> : <Play size={17} weight="fill" aria-hidden="true" />}{playing ? 'Pause' : active === steps.length - 1 ? 'Replay' : 'Animate'}</button>
      <button type="button" className="diagram-icon-button" title="Next step" aria-label="Next step" disabled={active === steps.length - 1} onClick={() => select(active + 1)}><ArrowRight size={19} aria-hidden="true" /></button>
    </div>
  </div>;
}

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return <div className="diagram-choices" role="group" aria-label={label}>
    {options.map(option => <button type="button" key={option.value} aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}

function Node({ index, flow, icon, title, subtitle, className = '' }: { index: number; flow: Walkthrough; icon: ReactNode; title: string; subtitle: string; className?: string }) {
  return <button type="button" className={`diagram-node ${className}`} aria-current={flow.active === index ? 'step' : undefined} onClick={() => flow.select(index)}>
    <span className="diagram-node-icon" aria-hidden="true">{icon}</span>
    <span><strong>{title}</strong><small>{subtitle}</small></span>
    {flow.active > index && <Check className="diagram-done" size={15} aria-hidden="true" />}
  </button>;
}

function Connector({ active, horizontal = false, skipped = false, label }: { active: boolean; horizontal?: boolean; skipped?: boolean; label?: string }) {
  return <div aria-hidden="true" className={`diagram-link ${horizontal ? 'diagram-link-horizontal' : ''}${active ? ' is-flowing' : ''}${skipped ? ' is-skipped' : ''}`}>
    {!skipped && <i />}<span>{label}</span>{!skipped && (horizontal ? <ArrowRight size={14} /> : <ArrowDown size={14} />)}
  </div>;
}

const modelMiB = Math.round(MODELS.stems.bytes / 1024 ** 2);

export function BrowserPipeline() {
  const [visit, setVisit] = useState<'first' | 'cached'>('first');
  const [device, setDevice] = useState<'gpu' | 'cpu'>('gpu');
  const flow = useWalkthrough(5);
  const cached = visit === 'cached';
  const steps: Step[] = [
    { title: cached ? 'Start with a saved model' : 'Fetch the trained model', description: cached ? 'The browser finds the saved model in local storage and checks its integrity again. A valid copy skips the model download.' : `Hugging Face serves a pinned ONNX model file (${modelMiB} MiB). The browser requests it when you first need to separate audio.` },
    { title: 'Verify the file', description: 'Stemify checks the byte count and SHA-256 fingerprint. A verified download can be kept in browser storage and reused on later visits.' },
    { title: 'Load the browser engine', description: 'The site serves the large WebAssembly engine in two pieces. The browser reassembles and verifies the engine, then ONNX Runtime Web loads the model.' },
    { title: 'Connect it to the audio', description: 'A background Web Worker opens an inference session with the verified model and runtime. Your audio is decoded into samples on your device and sent to that session in sections.' },
    { title: device === 'gpu' ? 'Run on your GPU via WebGPU' : 'Run on your CPU via WebAssembly', description: device === 'gpu' ? 'A compatible graphics chip performs many calculations in parallel. The resulting stems stay in browser memory for playback and export.' : 'The CPU can execute the same HTDemucs graph through WebAssembly when GPU processing is unavailable or CPU is selected. The results stay on your device.' },
  ];
  return <section className="diagram-panel model-diagram" aria-label="Interactive browser model diagram">
    <header className="diagram-header">
      <div><h3>From the internet to your device</h3><p>Four-stem example. Change the conditions or select a stage.</p></div>
      <div className="diagram-options">
        <Choice label="Model cache state" value={visit} options={[{ value: 'first', label: 'First use' }, { value: 'cached', label: 'Model cached' }]} onChange={value => { setVisit(value); flow.select(0); }} />
        <Choice label="Processing device" value={device} options={[{ value: 'gpu', label: 'GPU' }, { value: 'cpu', label: 'CPU' }]} onChange={value => { setDevice(value); flow.select(4); }} />
      </div>
    </header>
    <WalkthroughControls flow={flow} steps={steps} />
    <div className="model-map">
      <div className="model-external">
        <span className="diagram-zone-label">Online</span>
        <div className="model-lanes">
          <Node index={0} flow={flow} icon={<CloudArrowDown size={25} />} title="Hugging Face" subtitle={cached ? 'Model download skipped' : `HTDemucs · ${modelMiB} MiB`} className={cached ? 'is-bypassed' : ''} />
          <Node index={2} flow={flow} icon={<CloudArrowDown size={25} />} title="Stemify hosting" subtitle="WebAssembly · 2 files" />
        </div>
        <div className="model-lanes model-transfer">
          <Connector active={!cached && flow.active === 0} skipped={cached} label={cached ? 'No model download' : 'Model download'} />
          <Connector active={flow.active === 2} label="Engine download / cache" />
        </div>
      </div>
      <div className="model-local">
        <div className="diagram-zone-label"><ShieldCheck size={16} aria-hidden="true" /> On your device · Browser</div>
        <div className="model-lanes">
          <Node index={1} flow={flow} icon={<HardDrive size={25} />} title="Verified model" subtitle={cached ? 'Read from browser storage' : 'Check fingerprint & cache'} className={cached && flow.active === 0 ? 'is-cache-source' : ''} />
          <Node index={2} flow={flow} icon={<Cpu size={25} />} title="ONNX Runtime Web" subtitle="Reassemble & verify engine" />
        </div>
        <div className="model-merge" aria-hidden="true"><i /><i /><ArrowDown size={14} /></div>
        <Node index={3} flow={flow} icon={<Split size={25} />} title="Background Web Worker" subtitle="Connects weights to the engine" className="model-worker" />
        <Connector active={flow.active === 3} />
        <div className="model-audio-route">
          <div className="diagram-passive-node"><FileAudio size={23} aria-hidden="true" /><strong>Your song</strong></div>
          <Connector horizontal active={flow.active === 4} />
          <Node index={4} flow={flow} icon={<Cpu size={25} />} title={device === 'gpu' ? 'GPU' : 'CPU'} subtitle={device === 'gpu' ? 'WebGPU' : 'WebAssembly'} />
          <Connector horizontal active={flow.active === 4} />
          <div className="diagram-passive-node"><AudioLines size={23} aria-hidden="true" /><strong>Stems</strong></div>
        </div>
      </div>
    </div>
  </section>;
}

const layers = [
  { name: 'Full mix', icon: AudioLines, tone: 'mix' },
  { name: 'Vocals', icon: Mic2, tone: 'vocals' },
  { name: 'Drums', icon: Drum, tone: 'drums' },
  { name: 'Bass', icon: Guitar, tone: 'bass' },
  { name: 'Other instruments', icon: Piano, tone: 'other' },
];

export function SampleWave({ peaks, normalize = false }: { peaks: number[]; normalize?: boolean }) {
  const scale = normalize ? 100 / Math.max(1, ...peaks) : 1;
  return <svg aria-hidden="true" viewBox={`0 0 ${peaks.length * 3} 64`} preserveAspectRatio="none">
    <path d={peaks.map((peak, index) => {
      const height = Math.max(0.6, peak * .28 * scale);
      return `M${index * 3 + 1.5} ${32 - height}v${height * 2}`;
    }).join('')} stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
  </svg>;
}

// Calculated with the same FFT helper used for audio processing, from a generated demo.
// Each hex digit encodes the strength of one of 36 logarithmic frequency bands.
const heatColors = ['#10171d', '#142632', '#173344', '#174956', '#1c6267', '#278174', '#3b9b7b', '#58b182', '#7bc185', '#a0d185', '#c6db87', '#e5db85', '#f3d07b', '#f7bd6b', '#ffc28b', '#ffe0bf'];

function Spectrogram({ values, name }: { values: string[]; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    for (const [y, row] of values.entries()) {
      for (let x = 0; x < row.length; x++) {
        ctx.fillStyle = heatColors[parseInt(row[x], 16)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }, [values]);
  return <canvas width={sample.columns} height={sample.rows} ref={canvas} role="img" aria-label={`${name} spectrogram, high frequencies on top and low frequencies below`} />;
}

const separationSteps: Step[] = [
  { title: 'Decode a section of the song', description: 'First the browser decodes the file into 44,100 samples per second, per stereo channel and adjusts their scale. HTDemucs works with about 7.8 seconds of those samples at a time.' },
  { title: 'Look at the sound in two ways', description: 'The waveform records how the signal changes over time. The spectrogram shows where sound energy appears at different frequencies. HTDemucs receives both representations.' },
  { title: 'Predict the individual sources', description: 'Two encoders turn the time and frequency views into learned features. A transformer helps the branches exchange information and use context. The network then predicts each source in both views.' },
  { title: 'Rebuild four playable tracks', description: 'Stemify converts the frequency prediction back into a waveform, adds the waveform prediction for each source, blends the shared edges between sections and restores the original signal scale.' },
];

function BranchConnector({ active, merge = false }: { active: boolean; merge?: boolean }) {
  return <svg aria-hidden="true" className={`diagram-fork${active ? ' is-flowing' : ''}${merge ? ' is-merging' : ''}`} viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
    <path className="fork-horizontal" d="M0 50H50 M50 25V75 M50 25H100 M50 75H100" vectorEffect="non-scaling-stroke" />
    <path className="fork-vertical" d="M50 0V50 M25 50H75 M25 50V100 M75 50V100" vectorEffect="non-scaling-stroke" />
  </svg>;
}

export function SeparationPipeline() {
  const flow = useWalkthrough(separationSteps.length);
  return <section className="diagram-panel separation-diagram" aria-label="Interactive separation diagram">
    <header className="diagram-header"><div><h3>Inside HTDemucs</h3><p>Select a stage to see what Stemify calculates.</p></div></header>
    <WalkthroughControls flow={flow} steps={separationSteps} />
    <div className="separation-map">
      <Node flow={flow} index={0} icon={<FileAudio size={26} />} title="Decoded audio" subtitle="Stereo audio samples" />
      <BranchConnector active={flow.active === 1} />
      <div className="separation-branches">
        <Node flow={flow} index={1} icon={<AudioLines size={24} />} title="Waveform" subtitle="Time-domain view" />
        <Node flow={flow} index={1} icon={<AudioLines size={24} />} title="Spectrogram" subtitle="Frequency-domain view" />
      </div>
      <BranchConnector active={flow.active === 2} merge />
      <Node flow={flow} index={2} icon={<Split size={27} />} title="HTDemucs" subtitle="Trained neural network" />
      <Connector horizontal active={flow.active === 3} />
      <Node flow={flow} index={3} icon={<AudioLines size={26} />} title="Reconstruct" subtitle="Four source estimates" />
    </div>
  </section>;
}

export function SignalInspector() {
  const [layer, setLayer] = useState(0);
  const signal = sample.signals[layer];
  return <section className="diagram-panel signal-explorer" aria-label="Interactive audio spectrum">
    <div className="signal-inspector">
      <div className="signal-inspector-heading">
        <h3>See the sound</h3>
        <p>Explore a generated {sample.duration}-second sample and its individual tracks.</p>
      </div>
      <div className="signal-tabs" role="group" aria-label="Sample track to inspect">
        {layers.map(({ name, icon: Icon, tone }, index) => <button type="button" className={`signal-tab signal-${tone}`} aria-pressed={layer === index} onClick={() => setLayer(index)} key={tone}><Icon size={18} aria-hidden="true" />{name}</button>)}
      </div>
      <div className={`signal-plots signal-${layers[layer].tone}`}>
        <figure className="signal-plot waveform-plot"><figcaption>Waveform <span>Amplitude over time</span></figcaption><div className="signal-waveframe"><SampleWave peaks={signal.peaks} /></div><div className="signal-axis"><span>0s</span><span>{sample.duration / 2}s</span><span>{sample.duration}s</span></div></figure>
        <figure className="signal-plot spectrum-plot"><figcaption>Spectrogram <span>Frequencies over time</span></figcaption><div className="signal-spectrumframe"><div className="signal-frequency-axis"><span>High</span><span>Low</span></div><Spectrogram values={signal.spectrum} name={layers[layer].name} /></div><div className="signal-axis"><span>0s</span><span>{sample.duration / 2}s</span><span>{sample.duration}s</span></div></figure>
      </div>
      <div className="signal-footnote"><span className="intensity-key"><i aria-hidden="true" /> Quiet <span>→</span> Strong</span><span>Calculated from synthetic audio. Individual tracks illustrate the target sources.</span></div>
    </div>
  </section>;
}

export function OverlapDiagram() {
  const [active, setActive] = useState(0);
  const fraction = SEPARATION_PROFILE.overlap;
  const seconds = MODELS.stems.samples / MODELS.stems.sampleRate;
  const advance = seconds * (1 - fraction);
  const total = seconds + advance * 2;
  const time = (value: number) => `${value.toFixed(1)}s`;
  return <figure className="diagram-panel overlap-diagram" aria-labelledby="overlap-caption">
    <div className="overlap-heading"><figcaption id="overlap-caption">Why the windows overlap</figcaption><p>The model works in {seconds.toFixed(1)}-second sections. Select a window to see where its shared edges meet the next section.</p></div>
    <div className="overlap-graphic">
      <div className="overlap-ruler"><span>0s</span><span>{time(total / 2)}</span><span>{time(total)}</span></div>
      <div className="overlap-rows">
        {[0, 1, 2].map(index => <div className="overlap-row" key={index}>
          <button type="button" aria-pressed={index === active} style={{ '--window-start': `${index * advance / total * 100}%`, '--window-width': `${seconds / total * 100}%`, '--edge': `${fraction * 100}%` } as CSSProperties} className={`overlap-window${index > 0 ? ' has-left-edge' : ''}${index < 2 ? ' has-right-edge' : ''}`} onClick={() => setActive(index)}><span>Window {String.fromCharCode(65 + index)}</span></button>
        </div>)}
      </div>
      <div className="overlap-summary" aria-live="polite"><span><strong>{time(active * advance)} – {time(active * advance + seconds)}</strong> · Window {String.fromCharCode(65 + active)}</span><span><i aria-hidden="true" /> {Math.round(fraction * 100)}% overlap</span></div>
    </div>
  </figure>;
}

type RouteStep = Step & { from: number; to: number; label: string; kind: 'request' | 'media' | 'local' };

const audioRoute: RouteStep[] = [
  { from: 0, to: 1, label: 'Public YouTube link', kind: 'request', title: 'Send the link to Stemify', description: 'The browser sends the normalized public video URL to the Stemify YouTube import endpoint.' },
  { from: 1, to: 2, label: 'Request an MP3', kind: 'request', title: 'Ask Samplecut for audio', description: 'The Cloudflare Worker sends the link and MP3 format request to Samplecut, which handles audio retrieval and conversion.' },
  { from: 2, to: 3, label: 'Retrieve source audio', kind: 'request', title: 'Extract audio from the source', description: 'Samplecut retrieves the YouTube audio and creates an MP3. Provider availability and limits can affect this step.' },
  { from: 2, to: 1, label: 'MP3 stream', kind: 'media', title: 'Check the provider response', description: 'The Worker checks the audio type, duration and file size, then forwards the MP3 bytes as a stream.' },
  { from: 1, to: 0, label: 'Stream audio to browser', kind: 'media', title: 'Receive the complete audio file', description: 'The browser accumulates the streamed bytes and checks the transfer length. The downloaded file is now available to the studio.' },
  { from: 0, to: 0, label: 'Save / import', kind: 'local', title: 'Save the MP3 or import it', description: 'For an MP3 download, the browser adds the YouTube thumbnail as cover art. Importing sends the audio to the local studio instead.' },
];

const videoRoute: RouteStep[] = [
  { from: 0, to: 1, label: 'Public YouTube link', kind: 'request', title: 'Look up the video', description: 'Your browser sends the public video URL to Prexzy APIs and requests available download links.' },
  { from: 1, to: 0, label: 'Available media links', kind: 'request', title: 'Choose a complete MP4', description: 'Stemify selects a YouTube CDN link that already contains both H.264 video and AAC audio. Video-only formats are excluded.' },
  { from: 0, to: 2, label: 'Selected MP4 address', kind: 'request', title: 'Request the file through Stemify', description: 'The browser passes the selected media address and title to the Cloudflare Worker. The Worker validates the address and format.' },
  { from: 2, to: 3, label: 'Request MP4 file', kind: 'request', title: 'Retrieve the original media', description: 'The Worker requests the actual MP4 bytes from the YouTube media CDN. It checks redirect destinations and enforces file limits.' },
  { from: 3, to: 2, label: 'Video + audio bytes', kind: 'media', title: 'Receive the MP4', description: 'The CDN sends a progressive MP4 containing both the video track and soundtrack. The Worker verifies the response type while streaming it.' },
  { from: 2, to: 0, label: 'Stream complete MP4', kind: 'media', title: 'Transfer to the browser', description: 'The browser receives the actual MP4 file through Stemify and checks the stream length.' },
  { from: 0, to: 0, label: 'Verify & save', kind: 'local', title: 'Verify both media tracks', description: 'The browser reads the file metadata and confirms it has both video and audio tracks and a supported duration. The original MP4 can then be saved.' },
];

export function YouTubePipeline() {
  const [format, setFormat] = useState<'mp3' | 'mp4'>('mp3');
  const audio = format === 'mp3';
  const route = audio ? audioRoute : videoRoute;
  const flow = useWalkthrough(route.length);
  const lanes = audio ? ['Browser', 'Stemify Worker', 'Samplecut', 'YouTube source'] : ['Browser', 'Prexzy APIs', 'Stemify Worker', 'YouTube CDN'];
  return <section className="diagram-panel youtube-diagram" aria-label="Interactive YouTube download diagram">
    <header className="diagram-header"><div><h3>Follow the request</h3><p>Two formats, two different routes.</p></div><Choice label="Download format" value={format} options={[{ value: 'mp3', label: 'MP3' }, { value: 'mp4', label: 'MP4' }]} onChange={value => { setFormat(value); flow.select(0); }} /></header>
    <WalkthroughControls flow={flow} steps={route} />
    <div className="route-board">
      <div className="route-lanes" aria-hidden="true">
        {lanes.map((name, index) => <div key={name} className={index === 0 ? 'route-browser' : ''}>{index === 0 ? <FileAudio size={23} /> : index === 3 ? <YoutubeLogo size={23} /> : <CloudArrowDown size={23} />}<strong>{name}</strong><small>{index === 0 ? 'On your device' : 'Online'}</small></div>)}
      </div>
      <div className="route-messages">
        {route.map((step, index) => {
          const span = Math.abs(step.from - step.to) + 1;
          const direction = step.from < step.to ? 'forward' : 'backward';
          return <div key={`${format}-${index}`} className="route-message-row">
            <button type="button" className={`route-message route-${step.kind} route-${direction}`} aria-current={flow.active === index ? 'step' : undefined} style={{ gridColumn: `${Math.min(step.from, step.to) + 1} / ${Math.max(step.from, step.to) + 2}`, '--arrow-inset': `${50 / span}%` } as CSSProperties} onClick={() => flow.select(index)}>
              <span className="route-message-mobile"><span>{lanes[step.from]}</span>{step.from !== step.to && <><ArrowRight size={13} aria-hidden="true" /><span>{lanes[step.to]}</span></>}</span>
              <strong>{step.label}</strong>
              {step.kind !== 'local' ? <span className="route-arrow" aria-hidden="true"><i />{direction === 'forward' ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}</span> : <Check className="route-check" size={15} aria-hidden="true" />}
            </button>
          </div>;
        })}
      </div>
      <div className="route-legend"><span><i /> Request or address</span><span><i /> Media bytes</span><span><Check size={14} /> Browser action</span></div>
      <div className="route-result"><span>{audio ? <FileAudio size={27} aria-hidden="true" /> : <FilmStrip size={27} aria-hidden="true" />}</span><div><strong>{audio ? 'MP3' : 'MP4'} file</strong><small>{audio ? 'Audio with thumbnail cover art when saved' : 'Video and audio in the same file'}</small></div><Download size={20} aria-hidden="true" /></div>
    </div>
  </section>;
}
