import { useEffect, useId, useRef, useState } from 'react';
import { Play, RotateCcw } from './icons';

const wave = (frequency: number, amplitude: number, seconds: number) => amplitude * Math.sin(2 * Math.PI * frequency * seconds);
const plotDuration = .02;
const plotWidth = 560;
const plotHeight = 160;

type Trace = { label: string; color: string; value: (seconds: number) => number; faint?: boolean };

function WavePlot({ traces, maximum = 1, samples = false, label }: { traces: Trace[]; maximum?: number; samples?: boolean; label: string }) {
  const y = (value: number) => plotHeight / 2 - value / maximum * (plotHeight / 2 - 10);
  return <figure className="lesson-plot">
    <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map(index => <line key={index} x1={index * plotWidth / 4} x2={index * plotWidth / 4} y1="0" y2={plotHeight} className="lesson-gridline" />)}
      {[-maximum, 0, maximum].map(value => <line key={value} x1="0" x2={plotWidth} y1={y(value)} y2={y(value)} className={value === 0 ? 'lesson-axisline' : 'lesson-gridline'} />)}
      {traces.map(trace => <path key={trace.label} d={Array.from({ length: 281 }, (_, index) => `${index ? 'L' : 'M'}${index * 2} ${y(trace.value(index / 280 * plotDuration)).toFixed(2)}`).join(' ')} stroke={trace.color} strokeWidth={trace.faint ? 1.4 : 2.5} opacity={trace.faint ? .55 : 1} fill="none" vectorEffect="non-scaling-stroke" />)}
      {samples && Array.from({ length: 25 }, (_, index) => {
        const value = traces[0].value(index / 24 * plotDuration);
        const x = index * plotWidth / 24;
        return <g key={index}><line x1={x} x2={x} y1={y(0)} y2={y(value)} className="lesson-sampleline" /><circle cx={x} cy={y(value)} r="3.5" fill={traces[0].color} /></g>;
      })}
    </svg>
    <div className="lesson-plot-axis"><span>0 ms</span><span>5</span><span>10</span><span>15</span><span>20 ms</span></div>
    {traces.length > 1 && <figcaption className="lesson-plot-legend">{traces.map(trace => <span key={trace.label}><i style={{ background: trace.color }} />{trace.label}</span>)}</figcaption>}
  </figure>;
}

function Slider({ label, value, min, max, step = 1, suffix, onChange }: { label: string; value: number; min: number; max: number; step?: number; suffix: string; onChange: (value: number) => void }) {
  const id = useId();
  return <div className="lesson-slider">
    <label htmlFor={id}>{label}<output>{value}{suffix}</output></label>
    <input id={id} aria-label={label} type="range" value={value} min={min} max={max} step={step} onChange={event => onChange(Number(event.target.value))} />
    <div><span>{min}{suffix}</span><span>{max}{suffix}</span></div>
  </div>;
}

export function SoundLab() {
  const [frequency, setFrequency] = useState(220);
  const [amplitude, setAmplitude] = useState(65);
  const [showSamples, setShowSamples] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const context = useRef<AudioContext | undefined>(undefined);
  useEffect(() => () => { void context.current?.close(); }, []);

  async function playTone() {
    if (playing) return;
    setPlaying(true);
    setAudioError(false);
    try {
      const audio = context.current ??= new AudioContext();
      await audio.resume();
      const oscillator = audio.createOscillator();
      const volume = audio.createGain();
      oscillator.frequency.value = frequency;
      oscillator.connect(volume).connect(audio.destination);
      const now = audio.currentTime;
      volume.gain.setValueAtTime(0, now);
      volume.gain.linearRampToValueAtTime(amplitude / 100 * .09, now + .035);
      volume.gain.setValueAtTime(amplitude / 100 * .09, now + .72);
      volume.gain.linearRampToValueAtTime(0, now + .8);
      oscillator.onended = () => { oscillator.disconnect(); volume.disconnect(); setPlaying(false); };
      oscillator.start(now);
      oscillator.stop(now + .8);
    } catch { setPlaying(false); setAudioError(true); }
  }

  return <section className="lesson-lab" aria-label="Interactive sound wave">
    <header><h3>A single sound</h3><p>Move the sliders, then listen to a short tone.</p></header>
    <div className="lesson-lab-split">
      <div>
        <WavePlot traces={[{ label: 'Tone', color: 'var(--explain-accent)', value: seconds => wave(frequency, amplitude / 100, seconds) }]} label={`A ${frequency} hertz tone with ${amplitude}% amplitude`} samples={showSamples} />
        <div className="lesson-inline-result"><strong>{frequency * plotDuration < 10 ? (frequency * plotDuration).toFixed(1) : Math.round(frequency * plotDuration)} cycles</strong><span>in this 20-millisecond view</span></div>
      </div>
      <div className="lesson-lab-controls">
        <Slider label="Frequency (pitch)" value={frequency} min={110} max={660} step={10} suffix=" Hz" onChange={setFrequency} />
        <Slider label="Amplitude (level)" value={amplitude} min={10} max={100} suffix="%" onChange={setAmplitude} />
        <label className="lesson-checkbox"><input type="checkbox" checked={showSamples} onChange={event => setShowSamples(event.target.checked)} /> Show digital samples</label>
        <button className="lesson-primary" type="button" disabled={playing} onClick={() => void playTone()}><Play size={17} weight="fill" aria-hidden="true" />{playing ? 'Playing…' : 'Hear tone'}</button>
        {audioError && <p role="status">Audio playback is unavailable. The graph still responds to the sliders.</p>}
      </div>
    </div>
    <div className="lesson-observation"><strong>What to notice</strong><p>A higher frequency packs more cycles into the same time. A larger amplitude makes the wave taller. The dots illustrate how a computer records measurements of the wave.</p></div>
  </section>;
}

export function MixingLab() {
  const [a, setA] = useState(65);
  const [b, setB] = useState(45);
  const [frequency, setFrequency] = useState(440);
  const same = frequency === 220;
  const tones = same ? [{ hz: 220, level: a + b, color: 'var(--explain-accent)' }] : [
    { hz: 220, level: a, color: 'var(--diagram-blue)' }, { hz: frequency, level: b, color: 'var(--diagram-amber)' },
  ];
  const sourceA = (t: number) => wave(220, a / 100, t);
  const sourceB = (t: number) => wave(frequency, b / 100, t);
  return <section className="lesson-lab" aria-label="Interactive mixing and frequencies">
    <header><h3>Mix two tones</h3><p>Change the second tone until it matches the first. Watch what the two graphs reveal.</p></header>
    <div className="lesson-lab-split">
      <div className="lesson-mix-plots">
        <div className="lesson-chart-label">Waveform <span>What the recording contains</span></div>
        <WavePlot traces={[{ label: 'Tone A', color: 'var(--diagram-blue)', value: sourceA, faint: true }, { label: 'Tone B', color: 'var(--diagram-amber)', value: sourceB, faint: true }, { label: 'Mixed signal', color: 'var(--explain-accent)', value: t => sourceA(t) + sourceB(t) }]} maximum={2} label="Two individual tone waves and their sum" />
        <div className="lesson-chart-label">Frequency spectrum <span>Which pitches are present</span></div>
        <figure className="lesson-spectrum" aria-label="Spectrum of the combined tones">
          <div className="lesson-spectrum-grid" aria-hidden="true">
            {tones.map(tone => <div className="lesson-spectrum-bar" key={tone.hz} style={{ left: `${tone.hz / 800 * 100}%`, height: `${tone.level / 200 * 100}%`, background: tone.color }}><span>{tone.hz} Hz</span></div>)}
          </div>
          <div className="lesson-plot-axis"><span>0 Hz</span><span>400</span><span>800 Hz</span></div>
        </figure>
      </div>
      <div className="lesson-lab-controls">
        <Slider label="Tone A level (220 Hz)" value={a} min={0} max={100} suffix="%" onChange={setA} />
        <Slider label="Tone B level" value={b} min={0} max={100} suffix="%" onChange={setB} />
        <Slider label="Tone B frequency" value={frequency} min={220} max={660} step={10} suffix=" Hz" onChange={setFrequency} />
        <button type="button" className="lesson-secondary" onClick={() => { setB(45); setFrequency(220); }}>Make pitches match</button>
        <button type="button" className="lesson-secondary" onClick={() => { setA(65); setB(45); setFrequency(440); }}><RotateCcw size={16} aria-hidden="true" /> Reset</button>
      </div>
    </div>
    <div className="lesson-observation" aria-live="polite"><strong>{same ? 'Both tones share one frequency' : 'Two different frequencies'}</strong><p>{same ? 'The waves have the same pitch and phase. Their amplitudes add into one peak. The spectrum cannot tell how much came from A or B without more information.' : 'The green waveform is the sum of the two signals. The spectrum reveals their separate pitches. A real voice and instruments often have overlapping frequencies.'}</p></div>
  </section>;
}

const trainingExamples = [
  { name: 'Long note', sustained: .9, hit: .1, target: .82 },
  { name: 'Drum hit', sustained: .1, hit: .95, target: .12 },
  { name: 'Voice and beat', sustained: .65, hit: .65, target: .59 },
  { name: 'Quiet melody', sustained: .35, hit: .15, target: .31 },
];
type Weights = [number, number];
const initialWeights: Weights = [.3, .64];
const predict = (example: typeof trainingExamples[number], weights: Weights) => weights[0] * example.sustained + weights[1] * example.hit;
const loss = (weights: Weights) => trainingExamples.reduce((sum, example) => sum + (predict(example, weights) - example.target) ** 2, 0) / trainingExamples.length;
const valueText = (value: number) => value.toFixed(2);

function initialTraining() { return { weights: initialWeights, history: [loss(initialWeights)] }; }

export function LearningLab() {
  const [state, setState] = useState(initialTraining);
  const [selected, setSelected] = useState(0);
  const example = trainingExamples[selected];
  const estimate = predict(example, state.weights);
  const completed = state.history.length - 1;

  const train = (count: number) => setState(previous => {
    let weights = previous.weights;
    const history = [...previous.history];
    for (let i = 0; i < count && history.length <= 100; i++) {
      let sustainedGradient = 0, hitGradient = 0;
      for (const record of trainingExamples) {
        const error = predict(record, weights) - record.target;
        sustainedGradient += error * record.sustained;
        hitGradient += error * record.hit;
      }
      const scale = .45 * 2 / trainingExamples.length;
      weights = [weights[0] - scale * sustainedGradient, weights[1] - scale * hitGradient];
      history.push(loss(weights));
    }
    return { weights, history };
  });
  const chart = state.history.map((error, index) => `${index ? 'L' : 'M'}${8 + 300 * index / Math.max(1, completed)} ${8 + 86 * (1 - error / state.history[0])}`).join(' ');

  return <section className="lesson-lab training-lab" aria-label="Interactive model training">
    <header><h3>Train a tiny model</h3><p>This example model estimates voice level from two clues, each on a scale from 0 (absent) to 1 (strong). It learns from four synthetic examples with known answers.</p></header>
    <div className="lesson-training-top">
      <div className="lesson-training-data">
        <span className="lesson-chart-label">Training examples</span>
        <div role="group" aria-label="Training example" className="lesson-example-list">
          {trainingExamples.map((record, index) => <button aria-pressed={selected === index} type="button" key={record.name} onClick={() => setSelected(index)}><span>{record.name}</span><strong>{valueText(record.target)}</strong></button>)}
        </div>
        <div className="lesson-training-inputs"><span>Sustained sound <strong>{valueText(example.sustained)}</strong></span><span>Short hit <strong>{valueText(example.hit)}</strong></span></div>
      </div>
      <div className="lesson-equation-block">
        <div className="lesson-chart-label">The model's calculation</div>
        <div className="lesson-prediction-equation" aria-label="Sustained sound times first weight plus short hit times second weight equals vocal estimate">
          <div><strong>{valueText(example.sustained)}</strong><small>Long sound</small></div><span>×</span><div className="lesson-weight"><strong>{valueText(state.weights[0])}</strong><small>Weight 1</small></div>
          <span>+</span>
          <div><strong>{valueText(example.hit)}</strong><small>Short hit</small></div><span>×</span><div className="lesson-weight"><strong>{valueText(state.weights[1])}</strong><small>Weight 2</small></div>
        </div>
        <div className="lesson-training-result" aria-live="polite">
          <div><span>Model's guess</span><strong>{valueText(estimate)}</strong><div className="lesson-value-track"><i style={{ width: `${Math.min(100, Math.max(0, estimate * 100))}%` }} /></div></div>
          <div><span>Known answer</span><strong>{valueText(example.target)}</strong><div className="lesson-value-track answer"><i style={{ width: `${example.target * 100}%` }} /></div></div>
        </div>
      </div>
    </div>
    <div className="lesson-training-bottom">
      <figure className="lesson-error-plot">
        <figcaption><span>Average prediction error (closer to zero is better)</span><strong>{loss(state.weights).toFixed(4)}</strong></figcaption>
        <svg viewBox="0 0 316 104" role="img" aria-label={`Prediction error after ${completed} training steps`}><line x1="8" y1="94" x2="308" y2="94" className="lesson-axisline"/><path d={chart} stroke="var(--explain-accent)" strokeWidth="2.5" fill="none" vectorEffect="non-scaling-stroke" /><circle cx={completed ? 308 : 8} cy={8 + 86 * (1 - loss(state.weights) / state.history[0])} r="4" fill="var(--explain-accent)" /></svg>
        <div className="lesson-plot-axis"><span>Before training</span><span>{completed} steps</span></div>
      </figure>
      <div className="lesson-lab-controls">
        <button type="button" className="lesson-primary" disabled={completed >= 100} onClick={() => train(1)}>Train 1 step</button>
        <button type="button" className="lesson-secondary" disabled={completed >= 100} onClick={() => train(10)}>Train 10 steps</button>
        <button type="button" className="lesson-secondary" onClick={() => setState(initialTraining())}><RotateCcw size={16} aria-hidden="true" /> Reset training</button>
      </div>
    </div>
    <div className="lesson-observation"><strong>{completed === 0 ? 'Start with an imperfect guess' : 'The weights adapt to the examples'}</strong><p>Every training step measures the errors across all four examples and changes the weights a little to reduce them. HTDemucs uses a much larger learned network to predict complete audio tracks.</p></div>
  </section>;
}
