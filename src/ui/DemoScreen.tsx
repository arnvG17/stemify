import { useState } from 'react';
import { AudioLines, Mic2, RotateCcw } from './icons';
import type { Tool } from '../core/types';

const lanes = [
  { name: 'Vocals', color: '#a99aff', seed: 3 },
  { name: 'Drums', color: '#ff8191', seed: 7 },
  { name: 'Bass', color: '#e8cb57', seed: 11 },
  { name: 'Other', color: '#36d879', seed: 17 },
];
function DemoWave({ seed, color }: { seed: number; color: string }) {
  return <svg viewBox="0 0 700 64" preserveAspectRatio="none" aria-hidden="true">{Array.from({ length: 90 }, (_, i) => {
    const height = 8 + Math.abs(Math.sin(i * seed * .37) * Math.cos(i * .19)) * 46;
    return <rect key={i} x={i * 7.8} y={(64 - height) / 2} width="4" height={height} rx="2" fill={color} />;
  })}</svg>;
}
export function DemoScreen({ tool = 'stems' }: { tool?: Tool }) {
  const [solo, setSolo] = useState(false), [volumes, setVolumes] = useState([100, 100, 100, 100]);
  const [bpm, setBpm] = useState(125), [pitch, setPitch] = useState(2);
  const rows = tool === 'vocals' ? [lanes[0], { name: 'Instrumental', color: '#36d879', seed: 17 }] : lanes;
  return <section className="demo-screen" aria-label={tool === 'tempo' ? 'BPM and key demo' : 'Stem mixer demo'}>
    <header className="demo-heading"><h2>{tool === 'tempo' ? 'Tempo demo' : 'Stem mixer demo'}</h2></header>
    {tool === 'tempo' ? <><div className="demo-tempo-controls"><div><span>Original</span><strong>100 <small>BPM</small></strong></div><span className="demo-arrow">→</span><label>Target tempo<strong>{bpm} <small>BPM</small></strong><input aria-label="Demo target BPM" type="range" min="50" max="200" value={bpm} onChange={e => setBpm(Number(e.target.value))} /></label><div className="demo-pitch"><span>Pitch</span><strong>{pitch > 0 ? '+' : ''}{pitch} <small>st</small></strong><div><button aria-label="Lower demo pitch" disabled={pitch <= -12} onClick={() => setPitch(pitch - 1)}>−</button><button aria-label="Raise demo pitch" disabled={pitch >= 12} onClick={() => setPitch(pitch + 1)}>+</button></div></div></div><div className="demo-wave-pair"><div><span>Original · 100 BPM</span><DemoWave seed={3} color="#a99aff" /></div><div><span>Your version · {(bpm / 100).toFixed(2)}× · {pitch > 0 ? '+' : ''}{pitch} st</span><DemoWave seed={bpm / 15} color="#36d879" /></div></div></> :
      <><div className="demo-track"><AudioLines size={17} /><strong>Studio sample</strong><button className="text-button" aria-pressed={solo} onClick={() => setSolo(!solo)}><Mic2 size={14} />{solo ? 'Show all layers' : 'Isolate vocals'}</button></div><div className="demo-lanes">{rows.map((lane, i) => <div key={lane.name} className="demo-lane" style={{ '--demo-color': lane.color, opacity: solo && i !== 0 ? .3 : 1 } as React.CSSProperties}><span><i />{lane.name}</span><div className="demo-wave" style={{ opacity: volumes[i] === 0 ? .15 : 1 }}><DemoWave seed={lane.seed} color={lane.color} /></div><label><span className="sr-only">{lane.name} demo volume</span><input aria-label={lane.name + ' demo volume'} type="range" min="0" max="150" value={volumes[i]} onChange={e => setVolumes(volumes.map((v, index) => index === i ? Number(e.target.value) : v))} /><output>{volumes[i]}%</output></label></div>)}</div></>}
    <footer><button className="text-button" onClick={() => { setSolo(false); setVolumes([100, 100, 100, 100]); setBpm(125); setPitch(2); }}><RotateCcw size={13} />Reset preview</button></footer>
  </section>;
}
