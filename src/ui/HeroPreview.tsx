import type { CSSProperties } from 'react';
import { Mic2 } from './icons';

const rows = [
  { name: 'Vocals', color: '#a99aff', background: '#30118d', tone: '#67567e', seed: 3 },
  { name: 'Drums', color: '#ff697d', background: '#780b22', tone: '#955843', seed: 7 },
  { name: 'Bass', color: '#f5cf25', background: '#3e3303', tone: '#92712c', seed: 11 },
  { name: 'Instruments', color: '#1ed760', background: '#06391a', tone: '#526744', seed: 5 },
];
export function HeroPreview({ isolated, onPreview }: { isolated: boolean; onPreview: () => void }) {
  return <section className="hero-preview" id="hero-preview" aria-label="Stem mixer demo">
    <header>
      <div><h2>Stem preview</h2><span className="hero-preview-status" aria-live="polite">{isolated ? 'Vocal isolated' : '4 stems'}</span></div>
      <button className="secondary-button preview-isolation" aria-pressed={isolated} onClick={onPreview}><Mic2 size={16} />{isolated ? 'Show All Stems' : 'Preview Vocal Isolation'}</button>
    </header>
    <div className="hero-preview-lanes">{rows.map(row => <div className={`hero-preview-lane ${isolated && row.name !== 'Vocals' ? 'dimmed' : ''}`} key={row.name} style={{ '--lane-color': row.color, '--lane-bg': row.background, '--lane-tone': row.tone } as CSSProperties}>
      <span><i />{row.name}</span>
      <div><svg viewBox="0 0 1000 64" preserveAspectRatio="none" aria-hidden="true">{Array.from({ length: 100 }, (_, i) => {
        const envelope = row.name === 'Vocals' ? Math.abs(Math.sin(i * .085)) ** 2 : 1;
        const height = 5 + Math.abs(Math.sin(i * row.seed * .37) * Math.cos(i * .19)) * 47 * envelope;
        return <rect key={i} x={i * 10 + 3} y={(64 - height) / 2} width="5" height={height} rx="2" fill="currentColor" />;
      })}</svg></div>
    </div>)}</div>
  </section>;
}
